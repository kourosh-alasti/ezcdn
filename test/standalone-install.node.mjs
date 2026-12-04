import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";

const source = new URL("../", import.meta.url);
const state = ".wrangler/ezcdn-standalone";
const account = "a".repeat(32);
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
		'export const unstable_readConfig = () => ({ main: "src/index.ts", vars: {} });',
	);
	write(
		"node_modules/wrangler/bin/wrangler.js",
		`import assert from "node:assert/strict";
		import { spawnSync } from "node:child_process";
		import { readFileSync, writeFileSync } from "node:fs";
		const args = process.argv.slice(2);
		assert.equal(args[0], "deploy", "scoped tokens cannot use Wrangler account discovery");
		const config = JSON.parse(readFileSync(args[args.indexOf("--config") + 1], "utf8"));
		assert.equal(config.account_id, "${account}");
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
		`,
	);
	write(
		"node_modules/cf/bin/cf",
		`import { existsSync, readFileSync, writeFileSync } from "node:fs";
		const [group, resource, , action, , payload] = process.argv.slice(2);
		if (group !== "zero-trust") throw new Error("scoped tokens cannot use account discovery");
		let result;
		if (resource === "organization") {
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
	return {
		run: ({ access = false, overlap = false, interrupt = false } = {}) => {
			const args = ["scripts/standalone.mjs", "install"];
			if (access) args.push("--access");
			if (interrupt) args.unshift("--import", "./interrupt.mjs");
			return spawnSync(process.execPath, args, {
				cwd,
				env: {
					...process.env,
					CLOUDFLARE_ACCOUNT_ID: account,
					CLOUDFLARE_API_TOKEN: "scoped-test-token",
					EZCDN_ACCESS_EMAIL: "admin@example.com",
					EZCDN_TEST_OVERLAP: overlap ? "1" : "",
				},
				encoding: "utf8",
				timeout: 10_000,
			});
		},
		read: (path) => readFileSync(join(cwd, path), "utf8"),
	};
}

test("installs with a scoped token and account ID without account discovery", (t) => {
	const { run, read } = fixture(t);
	const result = run();
	assert.equal(result.status, 0, result.stderr);
	assert.equal(JSON.parse(read("deployed.json")).account_id, account);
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
