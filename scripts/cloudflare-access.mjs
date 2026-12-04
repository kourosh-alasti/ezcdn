import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve("cf/package.json")), "bin", "cf");
const applications = ["zero-trust", "access", "applications"];

export function createAccessProvisioner(accountId) {
	const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };
	const run = (args, stdio = ["inherit", "pipe", "inherit"]) => {
		const result = spawnSync(process.execPath, [cli, ...args], { env, stdio, encoding: "utf8" });
		if (result.error) throw result.error;
		return result;
	};
	const json = (args, errorMessage) => {
		const result = run(args);
		if (result.status !== 0) throw new Error(errorMessage);
		const payload = JSON.parse(result.stdout);
		return payload.result ?? payload;
	};

	let email = env.EZCDN_ACCESS_EMAIL?.trim();
	if (!env.CLOUDFLARE_API_TOKEN) {
		const whoami = () => {
			const result = run(["auth", "whoami", "--json"]);
			return result.status === 0 ? JSON.parse(result.stdout) : null;
		};
		let auth = whoami();
		if (!auth?.authenticated && process.stdin.isTTY) {
			if (run(["auth", "login"], "inherit").status !== 0) {
				throw new Error("Cloudflare CLI sign-in failed.");
			}
			auth = whoami();
		}
		if (!auth?.authenticated) {
			throw new Error("Run pnpm exec cf auth login or provide a scoped CLOUDFLARE_API_TOKEN.");
		}
		email ||= auth.email?.trim();
	}
	if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
		throw new Error("Set EZCDN_ACCESS_EMAIL to the email address allowed to sign in.");
	}

	const organization = json(
		["zero-trust", "organization", "get"],
		"Could not read the Zero Trust organization. Check that Zero Trust is enabled and your credential has access.",
	);
	if (!organization.auth_domain) {
		throw new Error("Enable a Zero Trust organization for this Cloudflare account and retry.");
	}

	return (workerName, origin) => {
		const host = new URL(origin).hostname;
		const domain = `${host}/_console`;
		const name = `ezcdn console (${workerName})`;
		const destinations = ["/_console", "/api/v1"].map((path) => ({
			type: "public",
			uri: host + path,
		}));
		const existing = json(
			[...applications, "list", "--domain", domain],
			"Could not read Cloudflare Access applications. Check Access app permissions.",
		);
		let app = existing.find((candidate) => candidate.domain === domain);
		if (app && app.name !== name) {
			throw new Error("An existing Access application owns this console path.");
		}
		if (!app) {
			const request = {
				type: "self_hosted",
				name,
				domain,
				destinations,
				app_launcher_visible: false,
				http_only_cookie_attribute: true,
				path_cookie_attribute: false,
				same_site_cookie_attribute: "lax",
				policies: [
					{ name: "ezcdn administrator", decision: "allow", include: [{ email: { email } }] },
				],
			};
			app = json(
				[...applications, "create", "--body", JSON.stringify(request)],
				"Could not create the ezcdn Access application. Check Access app and policy permissions, then retry.",
			);
		}
		if (!/^[a-f0-9]{64}$/i.test(app.aud ?? "")) {
			throw new Error("Cloudflare Access did not report a valid application audience.");
		}
		return app.aud;
	};
}
