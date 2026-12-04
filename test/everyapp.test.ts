import { env as workerEnv } from "cloudflare:test";
import { DEV_ISSUER, DEV_PRIVATE_KEY_PEM, IDENTITY_DEV_KEY_ID } from "@every-app/sdk/dev";
import { mintPublicMarkerJwt, PUBLIC_HEADER } from "@every-app/sdk/internal";
import { callTool, listTools, testContext, testEnv, testRequest } from "@every-app/sdk/testing";
import { describe, expect, it } from "vitest";
import type { Bindings } from "../src/ctx";
import entry from "../src/entry.worker";

async function publicRequest(url: string, init?: RequestInit): Promise<Request> {
	const token = await mintPublicMarkerJwt(DEV_PRIVATE_KEY_PEM, {
		audience: "ezcdn",
		issuer: DEV_ISSUER,
		keyId: IDENTITY_DEV_KEY_ID,
	});
	const headers = new Headers(init?.headers);
	headers.set(PUBLIC_HEADER, token);
	return new Request(url, { ...init, headers });
}

function makeEveryAppEnv(extra?: Partial<Bindings>): Bindings {
	return testEnv({
		appId: "ezcdn",
		assets: (workerEnv as unknown as Bindings).ASSET_BUCKET,
		SIGNING_SECRET: "everyapp-test-signing-secret",
		DEFAULT_VISIBILITY: "private",
		BUCKET_LABEL: "team-assets",
		...extra,
	}) as unknown as Bindings;
}

describe("EveryApp runtime & MCP tools integration", () => {
	it("authenticates console & API via EveryApp Gateway identity and serves /o/** publicly (including % keys via /o/_b64/)", async () => {
		const env = makeEveryAppEnv();

		// Unauthenticated request without Gateway identity header is refused (401) by everyApp()
		const rawUnauth = await entry.fetch(
			new Request("https://ezcdn.apps.example.com/"),
			env,
			testContext(),
		);
		expect(rawUnauth.status).toBe(401);
		await rawUnauth.text();

		// Signed-in EveryApp member opens `/` directly into the console UI
		const rootReq = await testRequest("https://ezcdn.apps.example.com/", { appId: "ezcdn" });
		const rootRes = await entry.fetch(rootReq, env, testContext());
		expect(rootRes.status).toBe(200);
		expect(rootRes.headers.get("content-type")).toContain("text/html");
		expect(await rootRes.text()).toContain("ezcdn console");

		// App icon is publicly readable (Gateway injects signed x-everyapp-public marker)
		const iconReq = await publicRequest("https://ezcdn.apps.example.com/everyapp-icon.svg");
		const iconRes = await entry.fetch(iconReq, env, testContext());
		expect(iconRes.status).toBe(200);
		expect(iconRes.headers.get("content-type")).toContain("image/svg+xml");
		await iconRes.text();

		// Session endpoint reports EveryApp mode & Gateway user (with /o object prefix)
		const sessReq = await testRequest("https://ezcdn.apps.example.com/api/v1/auth/session", {
			appId: "ezcdn",
		});
		const sessRes = await entry.fetch(sessReq, env, testContext());
		expect(sessRes.status).toBe(200);
		const sessJson = (await sessRes.json()) as {
			data: {
				mode: string;
				authenticated: boolean;
				authMethod: string;
				user: { email: string; orgRole: string };
				config: { objectUrlPrefix: string };
			};
		};
		expect(sessJson.data.mode).toBe("everyapp");
		expect(sessJson.data.authenticated).toBe(true);
		expect(sessJson.data.authMethod).toBe("everyapp");
		expect(sessJson.data.user.email).toBeTruthy();
		expect(sessJson.data.config.objectUrlPrefix).toBe("/o");

		// Standalone login/logout are disabled in EveryApp mode
		const loginReq = await testRequest("https://ezcdn.apps.example.com/api/v1/auth/login", {
			appId: "ezcdn",
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ apiKey: "anything" }),
		});
		const loginRes = await entry.fetch(loginReq, env, testContext());
		expect(loginRes.status).toBe(400);
		await loginRes.text();

		// Upload a public object, a public `%`-filename object, and a private object
		const pubPutReq = await testRequest(
			"https://ezcdn.apps.example.com/api/v1/objects/ea-test/banner.txt?visibility=public",
			{
				appId: "ezcdn",
				method: "PUT",
				body: new TextEncoder().encode("public-banner"),
			},
		);
		const pubPutRes = await entry.fetch(pubPutReq, env, testContext());
		expect(pubPutRes.status).toBe(201);
		const pubPutJson = (await pubPutRes.json()) as { data: { url: string } };
		expect(pubPutJson.data.url).toBe("https://ezcdn.apps.example.com/o/ea-test/banner.txt");

		const pctPutReq = await testRequest(
			"https://ezcdn.apps.example.com/api/v1/objects/ea-test/100%25-organic.txt?visibility=public",
			{
				appId: "ezcdn",
				method: "PUT",
				body: new TextEncoder().encode("organic-percent"),
			},
		);
		const pctPutRes = await entry.fetch(pctPutReq, env, testContext());
		expect(pctPutRes.status).toBe(201);
		const pctPutJson = (await pctPutRes.json()) as { data: { key: string; url: string } };
		expect(pctPutJson.data.key).toBe("ea-test/100%-organic.txt");
		// Gateway-compatible `/o/_b64/...` URL contains zero `%` characters
		expect(pctPutJson.data.url).toContain("/o/_b64/");
		expect(pctPutJson.data.url).not.toContain("%");

		const anonPctReq = await publicRequest(pctPutJson.data.url);
		const anonPctCtx = testContext();
		const anonPctRes = await entry.fetch(anonPctReq, env, anonPctCtx);
		expect(anonPctRes.status).toBe(200);
		expect(await anonPctRes.text()).toBe("organic-percent");
		await Promise.all(anonPctCtx.waited);

		const privPutReq = await testRequest(
			"https://ezcdn.apps.example.com/api/v1/objects/ea-test/secret.txt?visibility=private",
			{
				appId: "ezcdn",
				method: "PUT",
				body: new TextEncoder().encode("private-secret"),
			},
		);
		const privPutRes = await entry.fetch(privPutReq, env, testContext());
		expect(privPutRes.status).toBe(201);
		await privPutRes.text();

		// Anonymous visitor on public route /o/** can fetch the public object
		const anonPubReq = await publicRequest("https://ezcdn.apps.example.com/o/ea-test/banner.txt");
		const anonPubCtx = testContext();
		const anonPubRes = await entry.fetch(anonPubReq, env, anonPubCtx);
		expect(anonPubRes.status).toBe(200);
		expect(await anonPubRes.text()).toBe("public-banner");
		await Promise.all(anonPubCtx.waited);

		const missingReq = await publicRequest("https://ezcdn.apps.example.com/o/ea-test/missing.txt");
		const missingRes = await entry.fetch(missingReq, env, testContext());
		expect(missingRes.status).toBe(404);
		const missingBody = await missingRes.text();
		for (const headers of [undefined, { Authorization: "Bearer rejected" }]) {
			const privateReq = await publicRequest(
				"https://ezcdn.apps.example.com/o/ea-test/secret.txt",
				{ headers },
			);
			const privateRes = await entry.fetch(privateReq, env, testContext());
			expect(privateRes.status).toBe(404);
			expect(await privateRes.text()).toBe(missingBody);
		}

		// Signed-in EveryApp member CAN fetch the private object directly (for console previews)
		const memberPrivReq = await testRequest("https://ezcdn.apps.example.com/o/ea-test/secret.txt", {
			appId: "ezcdn",
		});
		const memberPrivRes = await entry.fetch(memberPrivReq, env, testContext());
		expect(memberPrivRes.status).toBe(200);
		expect(await memberPrivRes.text()).toBe("private-secret");

		// Generate signed URL under /o/ and verify anonymous access succeeds
		const signReq = await testRequest("https://ezcdn.apps.example.com/api/v1/objects/sign", {
			appId: "ezcdn",
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ key: "ea-test/secret.txt", expiresIn: 300 }),
		});
		const signRes = await entry.fetch(signReq, env, testContext());
		expect(signRes.status).toBe(200);
		const signJson = (await signRes.json()) as { data: { url: string } };
		expect(signJson.data.url).toContain("/o/ea-test/secret.txt?");

		const signedAnonReq = await publicRequest(signJson.data.url);
		const signedAnonRes = await entry.fetch(signedAnonReq, env, testContext());
		expect(signedAnonRes.status).toBe(200);
		expect(await signedAnonRes.text()).toBe("private-secret");

		const expiredUrl = new URL(signJson.data.url);
		expiredUrl.searchParams.set("expires", "1");
		const expiredReq = await publicRequest(expiredUrl.toString());
		const expiredRes = await entry.fetch(expiredReq, env, testContext());
		expect(expiredRes.status).toBe(404);
		expect(await expiredRes.text()).toBe(missingBody);

		// Clean up
		const cleanupReq = await testRequest(
			"https://ezcdn.apps.example.com/api/v1/objects/batch-delete",
			{
				appId: "ezcdn",
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ prefixes: ["ea-test/"] }),
			},
		);
		const cleanupRes = await entry.fetch(cleanupReq, env, testContext());
		expect(cleanupRes.status).toBe(200);
		await cleanupRes.text();
	});

	it.each(["0", "-1"])("blocks even empty uploads with MAX_UPLOAD_SIZE=%s", async (limit) => {
		const env = makeEveryAppEnv({ MAX_UPLOAD_SIZE: limit });
		const objectsUrl = "https://ezcdn.apps.example.com/api/v1/objects";
		const key = "mcp/empty.txt";
		const form = new FormData();
		form.set("file", new File([], "empty.txt"));
		form.set("key", key);
		const multipart = await testRequest(objectsUrl, { appId: "ezcdn", method: "POST", body: form });
		const raw = await testRequest(`${objectsUrl}/${key}`, { appId: "ezcdn", method: "PUT" });
		for (const request of [multipart, raw]) {
			const response = await entry.fetch(request, env, testContext());
			expect(response.status).toBe(413);
			await response.text();
		}

		const upload = await callTool(
			entry,
			"put_text_object",
			{ key, content: "" },
			{ env, ctx: testContext() },
		);
		expect("result" in upload && upload.result.isError).toBe(true);
		expect(await env.assets?.head(key)).toBeNull();
	});

	it("exposes MCP agent tools with destructive hints, MAX_UPLOAD_SIZE, literal %20 keys, and scope enforcement", async () => {
		const env = makeEveryAppEnv({ MAX_UPLOAD_SIZE: "64" });

		const catalog = await listTools(entry, { env, ctx: testContext() });
		const byName = new Map(catalog.tools.map((t) => [t.name, t]));
		expect(byName.has("list_objects")).toBe(true);
		expect(byName.get("put_text_object")?.annotations?.destructiveHint).toBe(true);
		expect(byName.get("copy_object")?.annotations?.destructiveHint).toBe(true);
		expect(byName.get("copy_object")?.inputSchema.properties).not.toHaveProperty("deleteSource");
		expect(byName.get("delete_object")?.annotations?.destructiveHint).toBe(true);

		// Read-only MCP connection cannot invoke a write tool
		const refused = await callTool(
			entry,
			"put_text_object",
			{ key: "mcp/hello.md", content: "# hi", visibility: "private" },
			{ env, ctx: testContext(), scopes: ["mcp:read"] },
		);
		expect("error" in refused).toBe(true);

		// Oversized MCP upload is rejected cleanly by MAX_UPLOAD_SIZE
		const oversized = await callTool(
			entry,
			"put_text_object",
			{ key: "mcp/too-big.txt", content: "x".repeat(128), visibility: "private" },
			{ env, ctx: testContext() },
		);
		expect("result" in oversized && oversized.result.isError).toBe(true);

		// Distinct literal `%20` vs space keys remain isolated across put, read, sign, and delete
		const putPct = await callTool(
			entry,
			"put_text_object",
			{ key: "mcp/sales%20report.txt", content: "literal-percent", visibility: "private" },
			{ env, ctx: testContext() },
		);
		expect("result" in putPct && !putPct.result.isError).toBe(true);

		const copyKey = "mcp/copy.txt";
		const copy = await callTool(
			entry,
			"copy_object",
			{ sourceKey: "mcp/sales%20report.txt", destinationKey: copyKey },
			{ env, ctx: testContext() },
		);
		expect("result" in copy && !copy.result.isError).toBe(true);
		expect(await env.assets?.head("mcp/sales%20report.txt")).toBeTruthy();
		const copied = await env.assets?.get(copyKey);
		expect(await copied?.text()).toBe("literal-percent");
		await env.assets?.delete(copyKey);

		const putSpace = await callTool(
			entry,
			"put_text_object",
			{ key: "mcp/sales report.txt", content: "space-version", visibility: "private" },
			{ env, ctx: testContext() },
		);
		expect("result" in putSpace && !putSpace.result.isError).toBe(true);

		// Deleting `mcp/sales%20report.txt` must NOT touch `mcp/sales report.txt`
		const delPct = await callTool(
			entry,
			"delete_object",
			{ key: "mcp/sales%20report.txt" },
			{ env, ctx: testContext() },
		);
		expect("result" in delPct && !delPct.result.isError).toBe(true);

		const readSpace = await callTool(
			entry,
			"read_text_object",
			{ key: "mcp/sales report.txt" },
			{ env, ctx: testContext(), scopes: ["mcp:read"] },
		);
		expect("result" in readSpace && !readSpace.result.isError).toBe(true);
		if ("result" in readSpace) {
			expect(readSpace.result.content[0]?.text).toContain("space-version");
		}

		// Read-only MCP connection cannot mint signed share URLs for private objects
		const signRefused = await callTool(
			entry,
			"create_signed_url",
			{ key: "mcp/sales report.txt", expiresIn: 600 },
			{ env, ctx: testContext(), scopes: ["mcp:read"] },
		);
		expect("error" in signRefused).toBe(true);

		// Full MCP connection can mint signed share URLs and delete remaining key
		const signRes = await callTool(
			entry,
			"create_signed_url",
			{ key: "mcp/sales report.txt", expiresIn: 600 },
			{ env, ctx: testContext() },
		);
		expect("result" in signRes && !signRes.result.isError).toBe(true);

		const delSpace = await callTool(
			entry,
			"delete_object",
			{ key: "mcp/sales report.txt" },
			{ env, ctx: testContext() },
		);
		expect("result" in delSpace && !delSpace.result.isError).toBe(true);
	});
});
