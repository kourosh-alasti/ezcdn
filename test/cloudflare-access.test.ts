import { createExecutionContext, env } from "cloudflare:test";
import { expect, it } from "vitest";
import app from "../src";

it("requires the configured Access audience for console, management, and private previews", async () => {
	const audience = "test-ezcdn-access-audience";
	const bindings = { ...env, CLOUDFLARE_ACCESS_AUD: audience };
	const url = "https://ezcdn.example.com";
	const request = (path: string, init?: RequestInit, aud?: string) => {
		const context = createExecutionContext();
		if (aud) Object.assign(context, { access: { aud } });
		return app.fetch(new Request(url + path, init), bindings, context);
	};
	const management = "/api/v1/objects";
	const consolePath = "/_console";
	const previewPath = `/api/v1/content/_b64/${btoa("access-test/private.txt").replace(/=+$/, "")}`;

	const forged = {
		headers: { "Cf-Access-Jwt-Assertion": "unverified", "X-API-Key": "test-api-key-secret" },
	};
	expect((await request(management, forged)).status).toBe(401);
	expect((await request(consolePath, undefined, "different-app")).status).toBe(401);
	expect((await request(consolePath, undefined, audience)).status).toBe(200);

	const session = await request("/api/v1/auth/session", undefined, audience);
	expect(await session.json()).toMatchObject({
		data: { authenticated: true, mode: "cloudflare-access", authMethod: "cloudflare-access" },
	});
	const legacyLogin = await request("/api/v1/auth/login", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ apiKey: "test-api-key-secret" }),
	});
	expect(legacyLogin.status).toBe(400);
	expect(
		(
			await request(
				`${management}/access-test/blocked.txt`,
				{
					method: "PUT",
					headers: { Origin: "https://other.example.com" },
					body: "blocked",
				},
				audience,
			)
		).status,
	).toBe(403);

	const upload = (name: string, visibility: string) =>
		request(
			`${management}/access-test/${name}?visibility=${visibility}`,
			{ method: "PUT", body: visibility },
			audience,
		);
	expect((await upload("private.txt", "private")).status).toBe(201);
	expect((await upload("public.txt", "public")).status).toBe(201);
	expect((await request(previewPath)).status).toBe(401);
	const preview = await request(previewPath, undefined, audience);
	expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
	expect(await preview.text()).toBe("private");
	expect((await request("/access-test/private.txt")).status).toBe(404);
	expect(await (await request("/access-test/public.txt")).text()).toBe("public");

	const sign = await request(
		`${management}/sign`,
		{
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ key: "access-test/private.txt", expiresIn: 300 }),
		},
		audience,
	);
	const signed = await sign.json<{ data: { url: string } }>();
	expect(await (await request(signed.data.url.slice(url.length))).text()).toBe("private");
});
