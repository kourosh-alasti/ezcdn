import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import {
	linkSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";
import { CONSOLE_LOGIN_TTL_SECONDS, createConsoleLoginToken } from "../src/lib/crypto.ts";
import { createAccessProvisioner } from "./cloudflare-access.mjs";
import { acquireDeploymentLock, acquireLock } from "./standalone-deployment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const installDir = join(root, ".wrangler", "ezcdn-standalone");
const credentialsPath = join(installDir, "credentials.json");
const configPath = join(installDir, "wrangler.json");
const originPath = join(installDir, "origin");
const accessPath = join(installDir, "access-audience");
const require = createRequire(import.meta.url);
const wrangler = join(dirname(require.resolve("wrangler/package.json")), "bin", "wrangler.js");
const wranglerCli = require.resolve("wrangler");
const deploymentPreload = new URL("./standalone-deployment.mjs", import.meta.url).href;

function readIfExists(path) {
	try {
		return readFileSync(path, "utf8");
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
		return null;
	}
}

function writeState(path, contents, exclusive = false) {
	const tempDir = mkdtempSync(join(dirname(path), ".state-"));
	const pending = join(tempDir, "pending");
	try {
		writeFileSync(pending, contents, { mode: 0o600, flush: true });
		if (exclusive) {
			linkSync(pending, path);
		} else {
			renameSync(pending, path);
		}
	} finally {
		rmSync(tempDir, { recursive: true, force: true });
	}
}

function runWrangler(args, options = {}) {
	const result = spawnSync(process.execPath, [wrangler, ...args], {
		cwd: root,
		stdio: "inherit",
		encoding: "utf8",
		...options,
	});
	if (result.error) throw result.error;
	return result;
}

async function chooseAccount(defaultAccount) {
	const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || defaultAccount;
	if (accountId) return accountId;

	const whoami = () => runWrangler(["whoami", "--json"], { stdio: "pipe" });
	let auth = whoami();
	if (
		auth.status !== 0 &&
		process.stdin.isTTY &&
		/"loggedIn"\s*:\s*false/.test(auth.stdout + auth.stderr)
	) {
		if (runWrangler(["login"]).status !== 0) throw new Error("Cloudflare sign-in failed.");
		auth = whoami();
	}
	if (auth.status !== 0) {
		throw new Error(
			`Wrangler could not verify your Cloudflare login. Run pnpm exec wrangler login and retry.\n${auth.stderr.trim()}`,
		);
	}

	const { accounts } = JSON.parse(auth.stdout);
	if (accounts.length === 0) throw new Error("This Cloudflare login has no available accounts.");
	if (accounts.length === 1) return accounts[0].id;
	if (!process.stdin.isTTY) {
		throw new Error("Set CLOUDFLARE_ACCOUNT_ID to select a Cloudflare account.");
	}

	console.log("Choose the Cloudflare account for ezcdn");
	for (const [index, account] of accounts.entries()) {
		console.log(`  ${index + 1}. ${account.name}`);
	}
	const prompt = createInterface({ input: process.stdin, output: process.stdout });
	try {
		const selected = Number(await prompt.question("Account number: "));
		if (!accounts[selected - 1]) throw new Error("Choose one of the listed account numbers.");
		return accounts[selected - 1].id;
	} finally {
		prompt.close();
	}
}

async function install(enableAccess) {
	mkdirSync(installDir, { recursive: true, mode: 0o700 });
	const lock = acquireLock(
		join(installDir, "install.lock"),
		"An ezcdn install is already running in this checkout.",
	);
	try {
		const owner = randomUUID();
		const deploymentLock = acquireDeploymentLock(installDir);
		try {
			// Disqualify a previous installer’s child that has yet to acquire its lock.
			writeState(join(installDir, "deploy-owner"), owner);
		} finally {
			deploymentLock.close();
		}
		await installLocked(enableAccess, owner);
	} finally {
		lock.close();
	}
}

async function installLocked(enableAccess, owner) {
	const source = unstable_readConfig({ config: join(root, "wrangler.jsonc") });
	let provisionAccess = null;
	if (!readIfExists(credentialsPath)) {
		const accountId = await chooseAccount(source.account_id);
		const accountCheck = runWrangler(["r2", "bucket", "list"], {
			env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId },
		});
		if (accountCheck.status !== 0) {
			throw new Error(
				"Could not access R2 in the selected Cloudflare account. Correct the account or credentials and retry.",
			);
		}
		if (enableAccess) provisionAccess = createAccessProvisioner(accountId);
		const credentials = {
			accountId,
			workerName: `ezcdn-${randomBytes(6).toString("hex")}`,
			secrets: {
				API_KEY: randomBytes(32).toString("hex"),
				CONSOLE_LOGIN_SECRET: randomBytes(32).toString("hex"),
				SIGNING_SECRET: randomBytes(32).toString("hex"),
			},
		};
		writeState(credentialsPath, JSON.stringify(credentials), true);
	}

	const { accountId, workerName, secrets } = JSON.parse(readFileSync(credentialsPath, "utf8"));
	if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_ACCOUNT_ID !== accountId) {
		throw new Error("This checkout already has an install for a different Cloudflare account.");
	}
	const savedOrigin = readIfExists(originPath);
	if (savedOrigin && (!enableAccess || readIfExists(accessPath))) return;
	if (enableAccess) provisionAccess ??= createAccessProvisioner(accountId);
	const config = savedOrigin
		? JSON.parse(readFileSync(configPath, "utf8"))
		: {
				name: workerName,
				account_id: accountId,
				main: relative(installDir, source.main),
				compatibility_date: source.compatibility_date,
				compatibility_flags: source.compatibility_flags,
				observability: source.observability,
				vars: source.vars,
				workers_dev: true,
				preview_urls: false,
				r2_buckets: [{ binding: "ASSET_BUCKET", bucket_name: `${workerName}-assets` }],
			};
	const origin = savedOrigin ?? deploy(config, owner, secrets);
	if (!savedOrigin) writeState(originPath, origin);
	if (provisionAccess) {
		const audience = provisionAccess(workerName, origin);
		config.vars.CLOUDFLARE_ACCESS_AUD = audience;
		deploy(config, owner);
		writeState(accessPath, audience);
	}
}

function deploy(config, owner, secrets) {
	writeState(configPath, JSON.stringify(config, null, "\t"));

	const tempDir = mkdtempSync(join(tmpdir(), "ezcdn-install-"));
	try {
		const outputPath = join(tempDir, "deploy.ndjson");
		const args = ["deploy", "--config", configPath, "--minify"];
		if (secrets) {
			const secretsPath = join(tempDir, "secrets.json");
			writeFileSync(secretsPath, JSON.stringify(secrets), { mode: 0o600 });
			args.push("--secrets-file", secretsPath);
		}
		const deployment = spawnSync(
			process.execPath,
			["--import", deploymentPreload, wranglerCli, ...args],
			{
				cwd: root,
				stdio: "inherit",
				env: {
					...process.env,
					WRANGLER_OUTPUT_FILE_PATH: outputPath,
					EZCDN_DEPLOY_INSTALL_DIR: installDir,
					EZCDN_DEPLOY_OWNER: owner,
				},
			},
		);
		if (deployment.error) throw deployment.error;
		if (deployment.status !== 0) {
			throw new Error(
				"Deployment stopped. Run the installer again to resume with the same resources.",
			);
		}
		const output = readIfExists(outputPath) ?? "";
		const workerName = config.name;
		const deployed = output
			.split("\n")
			.filter(Boolean)
			.map((line) => JSON.parse(line))
			.findLast((event) => event.type === "deploy" && event.worker_name === workerName);
		const target = deployed?.targets?.find(
			(url) => url.startsWith(`https://${workerName}.`) && url.endsWith(".workers.dev"),
		);
		if (!target) throw new Error("Wrangler did not report a workers.dev URL for this deployment.");
		return new URL(target).origin;
	} finally {
		rmSync(tempDir, { recursive: true, force: true });
	}
}

async function printConsoleUrl() {
	const origin = readIfExists(originPath);
	if (!origin) throw new Error("Run pnpm install:standalone to deploy ezcdn first.");
	const url = new URL("/_console", origin);
	if (readIfExists(accessPath)) {
		console.log("Sign in to the console with Cloudflare Access");
		console.log(url.href);
		return;
	}
	const { secrets } = JSON.parse(readFileSync(credentialsPath, "utf8"));
	url.hash = `login=${await createConsoleLoginToken(secrets.CONSOLE_LOGIN_SECRET, url.origin)}`;
	console.log(`\nOpen this console sign-in link within ${CONSOLE_LOGIN_TTL_SECONDS / 60} minutes`);
	console.log(url.href);
}

try {
	if (process.argv[2] === "install") await install(process.argv.slice(3).includes("--access"));
	await printConsoleUrl();
} catch (error) {
	console.error(`ezcdn: ${error.message}`);
	process.exitCode = 1;
}
