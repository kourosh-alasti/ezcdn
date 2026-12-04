import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const source = new URL("../", import.meta.url);
const state = ".wrangler/ezcdn-standalone";
const account = "a".repeat(32);
const otherR2Account = "c".repeat(32);
const audience = "b".repeat(64);

function fixture(t) {
	const cwd = mkdtempSync(join(tmpdir(), "ezcdn-installer-test-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	function write(path, contents) {
		const destination = join(cwd, path);
		mkdirSync(dirname(destination), { recursive: true });
		writeFileSync(destination, contents);
	}
	for (const path of [
		"scripts/standalone.mjs",
		"scripts/standalone-deployment.mjs",
		"scripts/cloudflare-access.mjs",
		"src/lib/crypto.ts",
	]) {
		const destination = join(cwd, path);
		mkdirSync(dirname(destination), { recursive: true });
		copyFileSync(new URL(path, source), destination);
	}
	for (const pkg of ["wrangler", "cf"]) {
		write(`node_modules/${pkg}/package.json`, '{ "type": "module", "main": "index.js" }');
	}
	write(
		"node_modules/wrangler/index.js",
		`import assert from "node:assert/strict";
		import { spawnSync } from "node:child_process";
		import { existsSync, readFileSync, writeFileSync } from "node:fs";
		import { setTimeout } from "node:timers/promises";
		import { fileURLToPath } from "node:url";
		export const unstable_readConfig = () => ({ main: "src/index.ts", vars: {} });
		if (process.argv[1] === fileURLToPath(import.meta.url)) await deploy();
		async function deploy() {
		const args = process.argv.slice(2);
		assert.equal(args[0], "deploy", "scoped tokens cannot use Wrangler account discovery");
		const config = JSON.parse(readFileSync(args[args.indexOf("--config") + 1], "utf8"));
		assert.equal(config.account_id, "${account}");
		if (process.env.EZCDN_TEST_PAUSE) {
			console.log("Wrangler started");
			const deadline = Date.now() + 8000;
			while (!existsSync("release-deploy")) {
				assert.ok(Date.now() < deadline, "mocked Wrangler deployment did not resume");
				await setTimeout(10);
			}
		}
		if (process.env.EZCDN_TEST_OVERLAP) {
			const competing = spawnSync(process.execPath, ["scripts/standalone.mjs", "install", "--access"], {
				env: { ...process.env, EZCDN_TEST_OVERLAP: "" }, encoding: "utf8",
			});
			assert.equal(competing.status, 1, competing.stdout + competing.stderr);
			assert.match(competing.stderr, /install is already running/);
		}
		writeFileSync("deployed.json", JSON.stringify(config));
		writeFileSync(process.env.WRANGLER_OUTPUT_FILE_PATH, JSON.stringify({
			type: "deploy", worker_name: config.name,
			targets: ["https://" + config.name + ".test.workers.dev"],
		}));
		}
		`,
	);
	write(
		"node_modules/wrangler/bin/wrangler.js",
		`import assert from "node:assert/strict";
		assert.deepEqual(process.argv.slice(2), ["r2", "bucket", "list"], "unexpected account discovery");
		if (!process.env.CLOUDFLARE_API_TOKEN && process.env.WRANGLER_LOG !== "warn") {
			console.log("Opening a link in your default browser: https://auth.example.com/sign-in");
		}
		if (!["${account}", "${otherR2Account}"].includes(process.env.CLOUDFLARE_ACCOUNT_ID)) process.exitCode = 1;
		`,
	);
	write(
		"node_modules/cf/bin/cf",
		`import { existsSync, readFileSync, writeFileSync } from "node:fs";
		const [group, resource, , action, , payload] = process.argv.slice(2);
		if (group !== "zero-trust") throw new Error("scoped tokens cannot use account discovery");
		let result;
		if (resource === "organization") {
			if (process.env.CLOUDFLARE_ACCOUNT_ID !== "${account}") process.exit(1);
			result = { auth_domain: "test.cloudflareaccess.com" };
		} else if (action === "list") {
			result = existsSync("access-app.json") ? [JSON.parse(readFileSync("access-app.json", "utf8"))] : [];
		} else if (action === "create") {
			result = { ...JSON.parse(payload), aud: "${audience}" };
			writeFileSync("access-app.json", JSON.stringify(result), { flag: "wx" });
		}
		console.log(JSON.stringify(result));
		`,
	);
	write(
		"interrupt.mjs",
		`import fs from "node:fs";
		import { syncBuiltinESMExports } from "node:module";
		const rename = fs.renameSync;
		fs.renameSync = (from, to) => {
			if (to.endsWith("wrangler.json") && fs.readFileSync(from, "utf8").includes("CLOUDFLARE_ACCESS_AUD")) {
				process.exit(97);
			}
			return rename(from, to);
		};
		syncBuiltinESMExports();
		`,
	);
	function command({
		access = false,
		accountId = account,
		overlap = false,
		interrupt = false,
		pause = false,
		useToken = true,
	} = {}) {
		const args = ["scripts/standalone.mjs", "install"];
		if (access) args.push("--access");
		if (interrupt) args.unshift("--import", "./interrupt.mjs");
		return [
			process.execPath,
			args,
			{
				cwd,
				env: {
					...process.env,
					CLOUDFLARE_ACCOUNT_ID: accountId,
					CLOUDFLARE_API_TOKEN: useToken ? "scoped-test-token" : "",
					WRANGLER_LOG: "",
					EZCDN_ACCESS_EMAIL: "admin@example.com",
					EZCDN_TEST_OVERLAP: overlap ? "1" : "",
					EZCDN_TEST_PAUSE: pause ? "1" : "",
				},
				encoding: "utf8",
				timeout: 10_000,
			},
		];
	}
	return {
		run: (options) => spawnSync(...command(options)),
		start: (options) => spawn(...command(options)),
		read: (path) => readFileSync(join(cwd, path), "utf8"),
		write,
	};
}

test("installs with a scoped token and account ID without account discovery", (t) => {
	const { run, read } = fixture(t);
	const result = run();
	assert.equal(result.status, 0, result.stderr);
	assert.equal(JSON.parse(read("deployed.json")).account_id, account);
});

test("accepts a corrected account ID after the first account is rejected", (t) => {
	const { run, read } = fixture(t);
	const wrongAccount = { accountId: "f".repeat(32) };
	const rejected = run(wrongAccount);
	assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr);
	assert.match(rejected.stderr, /Could not access R2 in the selected Cloudflare account/);
	assert.throws(() => read(`${state}/credentials.json`), { code: "ENOENT" });
	assert.throws(() => read("deployed.json"), { code: "ENOENT" });

	const corrected = run();
	assert.equal(corrected.status, 0, corrected.stderr);
	assert.equal(JSON.parse(read(`${state}/credentials.json`)).accountId, account);
	assert.match(
		run(wrongAccount).stderr,
		/already has an install for a different Cloudflare account/,
	);
});

test("leaves Wrangler’s first-time sign-in URL visible during the account check", (t) => {
	const { run } = fixture(t);
	const result = run({ useToken: false });
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /Opening a link in your default browser/);
});

test("leaves an R2 account unset if the requested Access setup fails its preflight", (t) => {
	const { run, read } = fixture(t);
	const rejected = run({ accountId: otherR2Account, access: true });
	assert.equal(rejected.status, 1, rejected.stdout + rejected.stderr);
	assert.match(rejected.stderr, /Could not read the Zero Trust organization/);
	assert.throws(() => read(`${state}/credentials.json`), { code: "ENOENT" });
	assert.throws(() => read("deployed.json"), { code: "ENOENT" });
	assert.throws(() => read("access-app.json"), { code: "ENOENT" });

	const corrected = run({ access: true });
	assert.equal(corrected.status, 0, corrected.stderr);
	assert.equal(JSON.parse(read(`${state}/credentials.json`)).accountId, account);
	assert.equal(read(`${state}/access-audience`), audience);
});

test("rejects a concurrent Access install while a plain deploy holds the checkout lock", (t) => {
	const { run, read } = fixture(t);
	const plain = run({ overlap: true });
	assert.equal(plain.status, 0, plain.stderr);
	const access = run({ access: true });
	assert.equal(access.status, 0, access.stderr);
	assert.equal(JSON.parse(read("deployed.json")).vars.CLOUDFLARE_ACCESS_AUD, audience);
	assert.equal(read(`${state}/access-audience`), audience);
});

test("reuses the original config and Access app after an interrupted config write", (t) => {
	const { run, read } = fixture(t);
	const installed = run();
	assert.equal(installed.status, 0, installed.stderr);
	const config = read(`${state}/wrangler.json`);
	const credentials = read(`${state}/credentials.json`);
	const origin = read(`${state}/origin`);
	assert.equal(run({ access: true, interrupt: true }).status, 97);
	assert.equal(read(`${state}/wrangler.json`), config);

	const resumed = run({ access: true });
	assert.equal(resumed.status, 0, resumed.stderr);
	assert.equal(read(`${state}/credentials.json`), credentials);
	assert.equal(read(`${state}/origin`), origin);
	assert.equal(JSON.parse(read("deployed.json")).vars.CLOUDFLARE_ACCESS_AUD, audience);
});

test("blocks an Access retry while Wrangler outlives a killed installer", async (t) => {
	const { run, start, write, read } = fixture(t);
	const installer = start({ pause: true });
	const exited = once(installer, "exit");
	const closed = once(installer, "close");
	installer.stdout.setEncoding("utf8");
	const started = new Promise((resolve, reject) => {
		let output = "";
		installer.stdout.on("data", (chunk) => {
			output += chunk;
			if (output.includes("Wrangler started")) resolve();
		});
		installer.once("close", () => reject(new Error("Wrangler did not start")));
	});
	try {
		await started;
		installer.kill("SIGKILL");
		await exited;
		const blocked = run({ access: true });
		assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
		assert.match(blocked.stderr, /Wrangler deployment is still running/);
	} finally {
		write("release-deploy", "");
		await closed;
	}
	const resumed = run({ access: true });
	assert.equal(resumed.status, 0, resumed.stderr);
	assert.equal(JSON.parse(read("deployed.json")).vars.CLOUDFLARE_ACCESS_AUD, audience);
});
