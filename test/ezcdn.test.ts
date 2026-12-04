import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const API_KEY = "test-api-key-secret";

function authHeaders(extra?: Record<string, string>): HeadersInit {
	return {
		"X-API-Key": API_KEY,
		...extra,
	};
}

/**
 * Helper around SELF.fetch that eagerly reads the response body so Miniflare/workerd
 * streams are never left open during test teardown.
 */
async function req(url: string, init?: RequestInit) {
	const res = await SELF.fetch(url, init);
	const text = await res.text();
	return {
		status: res.status,
		headers: res.headers,
		text,
		json: <T = unknown>() => JSON.parse(text) as T,
	};
}

describe("ezcdn Worker integration", () => {
	it("serves health, console redirect, console HTML, OpenAPI 3.1, and docs", async () => {
		const health = await req("http://assets.example.com/health");
		expect(health.status).toBe(200);
		const healthJson = health.json<{ status: string; service: string; bucket: string }>();
		expect(healthJson.status).toBe("ok");
		expect(healthJson.service).toBe("ezcdn");
		expect(healthJson.bucket).toBe("test-assets");

		const root = await req("http://assets.example.com/", { redirect: "manual" });
		expect(root.status).toBe(302);
		expect(root.headers.get("location")).toBe("/_console");

		const consoleRes = await req("http://assets.example.com/_console");
		expect(consoleRes.status).toBe(200);
		expect(consoleRes.headers.get("content-type")).toContain("text/html");
		expect(consoleRes.headers.get("x-frame-options")).toBe("DENY");
		expect(consoleRes.text).toContain("ezcdn console");

		const specRes = await req("http://assets.example.com/api/v1/openapi.json");
		expect(specRes.status).toBe(200);
		const spec = specRes.json<{ openapi: string; paths: Record<string, unknown> }>();
		expect(spec.openapi).toBe("3.1.0");
		expect(spec.paths["/api/v1/objects"]).toBeDefined();
		expect(spec.paths["/{key}"]).toBeDefined();

		const docsRes = await req("http://assets.example.com/api/v1/docs");
		expect(docsRes.status).toBe(200);
		expect(docsRes.text).toContain("/api/v1/openapi.json");
	});

	it("enforces API auth on management routes and supports console session login/logout", async () => {
		const unauth = await req("http://assets.example.com/api/v1/objects");
		expect(unauth.status).toBe(401);

		const badLogin = await req("http://assets.example.com/api/v1/auth/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ apiKey: "wrong-key" }),
		});
		expect(badLogin.status).toBe(401);

		const loginRes = await req("http://assets.example.com/api/v1/auth/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ apiKey: API_KEY }),
		});
		expect(loginRes.status).toBe(200);
		const setCookie = loginRes.headers.get("set-cookie") ?? "";
		expect(setCookie).toContain("ezcdn_session=");
		expect(setCookie).toContain("HttpOnly");

		const cookiePair = setCookie.split(";")[0];

		const sessionRes = await req("http://assets.example.com/api/v1/auth/session", {
			headers: { Cookie: cookiePair },
		});
		const sessionJson = sessionRes.json<{
			data: { authenticated: boolean; authMethod: string };
		}>();
		expect(sessionJson.data.authenticated).toBe(true);
		expect(sessionJson.data.authMethod).toBe("session");

		// Session cookie grants access to management API
		const listWithCookie = await req("http://assets.example.com/api/v1/objects", {
			headers: { Cookie: cookiePair },
		});
		expect(listWithCookie.status).toBe(200);

		// Bearer token auth also works
		const listWithBearer = await req("http://assets.example.com/api/v1/objects", {
			headers: { Authorization: `Bearer ${API_KEY}` },
		});
		expect(listWithBearer.status).toBe(200);

		const logoutRes = await req("http://assets.example.com/api/v1/auth/logout", {
			method: "POST",
			headers: { Cookie: cookiePair },
		});
		expect(logoutRes.status).toBe(200);
	});

	it("uploads and serves public assets with MIME inference, ETag/304, HEAD, Range/206, download, and CORS", async () => {
		const payload = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
		const putRes = await req(
			"http://assets.example.com/api/v1/objects/public-test/sample.txt?visibility=public",
			{
				method: "PUT",
				headers: authHeaders({
					"Cache-Control": "public, max-age=600",
					"X-Ezcdn-Metadata": JSON.stringify({ project: "ezcdn" }),
				}),
				body: new TextEncoder().encode(payload),
			},
		);
		expect(putRes.status).toBe(201);
		const putJson = putRes.json<{
			success: boolean;
			data: { key: string; visibility: string; contentType: string; url: string };
		}>();
		expect(putJson.success).toBe(true);
		expect(putJson.data.key).toBe("public-test/sample.txt");
		expect(putJson.data.visibility).toBe("public");
		expect(putJson.data.contentType).toBe("text/plain; charset=utf-8");
		expect(putJson.data.url).toBe("http://assets.example.com/public-test/sample.txt");

		// Public GET directly from custom domain without auth
		const getRes = await req("http://assets.example.com/public-test/sample.txt");
		expect(getRes.status).toBe(200);
		expect(getRes.text).toBe(payload);
		expect(getRes.headers.get("x-ezcdn-visibility")).toBe("public");
		expect(getRes.headers.get("cache-control")).toBe("public, max-age=600");
		expect(getRes.headers.get("access-control-allow-origin")).toBe("*");
		const etag = getRes.headers.get("etag") ?? "";
		expect(etag).toBeTruthy();

		// Conditional 304 Not Modified
		const notModified = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { "If-None-Match": etag },
		});
		expect(notModified.status).toBe(304);

		// HEAD request
		const headRes = await req("http://assets.example.com/public-test/sample.txt", {
			method: "HEAD",
		});
		expect(headRes.status).toBe(200);
		expect(headRes.headers.get("content-length")).toBe(String(payload.length));
		expect(headRes.text).toBe("");

		// Range request (206 Partial Content)
		const rangeRes = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { Range: "bytes=0-9" },
		});
		expect(rangeRes.status).toBe(206);
		expect(rangeRes.headers.get("content-range")).toBe(`bytes 0-9/${payload.length}`);
		expect(rangeRes.text).toBe("0123456789");

		// Out-of-bounds Range (416)
		const badRange = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { Range: "bytes=9999-10000" },
		});
		expect(badRange.status).toBe(416);

		// Forced download disposition
		const dlRes = await req("http://assets.example.com/public-test/sample.txt?download=1");
		expect(dlRes.status).toBe(200);
		expect(dlRes.headers.get("content-disposition")).toContain('attachment; filename="sample.txt"');
		expect(dlRes.text).toBe(payload);

		// CORS preflight
		const optRes = await req("http://assets.example.com/public-test/sample.txt", {
			method: "OPTIONS",
		});
		expect(optRes.status).toBe(204);
		expect(optRes.headers.get("access-control-allow-origin")).toBe("*");
	});

	it("protects private objects and allows access via API key or HMAC signed URL", async () => {
		const secretBody = JSON.stringify({ secret: "top-secret-42" });

		// Multipart upload with default visibility (private)
		const form = new FormData();
		form.append("file", new File([secretBody], "config.json", { type: "application/json" }));
		form.append("prefix", "private-docs");

		const uploadRes = await req("http://assets.example.com/api/v1/objects", {
			method: "POST",
			headers: authHeaders(),
			body: form,
		});
		expect(uploadRes.status).toBe(201);
		const uploadJson = uploadRes.json<{
			data: { key: string; visibility: string };
		}>();
		expect(uploadJson.data.key).toBe("private-docs/config.json");
		expect(uploadJson.data.visibility).toBe("private");

		// Unauthenticated access is blocked (401)
		const unauthGet = await req("http://assets.example.com/private-docs/config.json");
		expect(unauthGet.status).toBe(401);

		// API key header grants direct access
		const authGet = await req("http://assets.example.com/private-docs/config.json", {
			headers: authHeaders(),
		});
		expect(authGet.status).toBe(200);
		expect(authGet.headers.get("cache-control")).toBe("private, no-store");
		expect(authGet.text).toBe(secretBody);

		// Generate HMAC signed URL
		const signRes = await req("http://assets.example.com/api/v1/objects/sign", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({
				key: "private-docs/config.json",
				expiresIn: 600,
				download: true,
			}),
		});
		expect(signRes.status).toBe(200);
		const signJson = signRes.json<{ data: { url: string } }>();
		const signedUrl = signJson.data.url;
		expect(signedUrl).toContain("expires=");
		expect(signedUrl).toContain("sig=");
		expect(signedUrl).toContain("download=1");

		// Signed URL works without any auth headers
		const signedGet = await req(signedUrl);
		expect(signedGet.status).toBe(200);
		expect(signedGet.headers.get("content-disposition")).toContain(
			'attachment; filename="config.json"',
		);
		expect(signedGet.text).toBe(secretBody);

		// Tampering with signed URL parameters fails (403)
		const tamperedUrl = signedUrl.replace("download=1", "download=0");
		const tamperedGet = await req(tamperedUrl);
		expect(tamperedGet.status).toBe(403);

		// Expired signed URL fails (403)
		const expiredUrl = new URL(signedUrl);
		expiredUrl.searchParams.set("expires", "1000000");
		const expiredGet = await req(expiredUrl.toString());
		expect(expiredGet.status).toBe(403);
	});

	it("supports metadata inspection/patching, visibility toggling, folders, copy/move, stats, and batch delete", async () => {
		// Create folder
		const folderRes = await req("http://assets.example.com/api/v1/objects/folders", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefix: "media/icons" }),
		});
		expect(folderRes.status).toBe(201);

		// Upload an object inside the folder (raw bytes without Content-Type -> auto-inferred as image/svg+xml)
		const putRes = await req("http://assets.example.com/api/v1/objects/media/icons/star.svg", {
			method: "PUT",
			headers: authHeaders({ "X-Ezcdn-Visibility": "private" }),
			body: new TextEncoder().encode("<svg></svg>"),
		});
		expect(putRes.status).toBe(201);

		// List root folders
		const rootListRes = await req("http://assets.example.com/api/v1/objects", {
			headers: authHeaders(),
		});
		const rootList = rootListRes.json<{
			data: { folders: Array<{ prefix: string; name: string }> };
		}>();
		expect(rootList.data.folders.some((f) => f.prefix === "media/")).toBe(true);

		// Inspect metadata
		const metaRes = await req(
			"http://assets.example.com/api/v1/objects/meta/media/icons/star.svg",
			{
				headers: authHeaders(),
			},
		);
		expect(metaRes.status).toBe(200);
		const metaJson = metaRes.json<{
			data: { visibility: string; contentType: string };
		}>();
		expect(metaJson.data.visibility).toBe("private");
		expect(metaJson.data.contentType).toBe("image/svg+xml");

		// Patch metadata: flip private -> public & add custom metadata
		const patchRes = await req(
			"http://assets.example.com/api/v1/objects/meta/media/icons/star.svg",
			{
				method: "PATCH",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({
					visibility: "public",
					httpMetadata: { cacheControl: "public, max-age=86400" },
					customMetadata: { author: "team" },
				}),
			},
		);
		expect(patchRes.status).toBe(200);

		// Now publicly accessible without auth
		const pubRes = await req("http://assets.example.com/media/icons/star.svg");
		expect(pubRes.status).toBe(200);
		expect(pubRes.text).toBe("<svg></svg>");

		// Move/rename object
		const moveRes = await req("http://assets.example.com/api/v1/objects/copy", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({
				sourceKey: "media/icons/star.svg",
				destinationKey: "media/icons/star-v2.svg",
				deleteSource: true,
			}),
		});
		expect(moveRes.status).toBe(200);

		const oldGone = await req("http://assets.example.com/media/icons/star.svg");
		expect(oldGone.status).toBe(404);

		const movedOk = await req("http://assets.example.com/media/icons/star-v2.svg");
		expect(movedOk.status).toBe(200);

		// Stats endpoint
		const statsRes = await req("http://assets.example.com/api/v1/stats", {
			headers: authHeaders(),
		});
		expect(statsRes.status).toBe(200);
		const statsJson = statsRes.json<{
			data: { totalObjects: number; publicCount: number; privateCount: number };
		}>();
		expect(statsJson.data.totalObjects).toBeGreaterThanOrEqual(1);
		expect(statsJson.data.publicCount).toBeGreaterThanOrEqual(1);

		// Recursive prefix delete
		const batchDel = await req("http://assets.example.com/api/v1/objects/batch-delete", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefixes: ["media/"] }),
		});
		expect(batchDel.status).toBe(200);
		const delJson = batchDel.json<{ data: { deletedCount: number } }>();
		expect(delJson.data.deletedCount).toBeGreaterThanOrEqual(2); // star-v2.svg + folder marker

		const afterDel = await req("http://assets.example.com/media/icons/star-v2.svg");
		expect(afterDel.status).toBe(404);
	});
});
