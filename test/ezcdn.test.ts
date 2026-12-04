import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
	createConsoleLoginToken,
	createSessionToken,
	verifyConsoleLoginToken,
} from "../src/lib/crypto";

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
	const buf = await res.arrayBuffer();
	const text = new TextDecoder().decode(buf);
	return {
		status: res.status,
		headers: res.headers,
		buf,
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
		expect(consoleRes.text).toContain("mobile-menu-btn");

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

		const listWithCookie = await req("http://assets.example.com/api/v1/objects", {
			headers: { Cookie: cookiePair },
		});
		expect(listWithCookie.status).toBe(200);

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

	it("exchanges an HTTPS console sign-in link for a session only on its intended origin", async () => {
		const origin = "https://assets.example.com";
		const secret = "test-console-login-secret";
		const loginToken = await createConsoleLoginToken(secret, origin);
		const login = (destination: string, token: string) =>
			req(`${destination}/api/v1/auth/login`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ loginToken: token }),
			});

		expect((await login("https://other.example.com", loginToken)).status).toBe(401);
		const insecureOrigin = "http://assets.example.com";
		const insecureToken = await createConsoleLoginToken(secret, insecureOrigin);
		expect((await login(insecureOrigin, insecureToken)).status).toBe(401);
		const sessionToken = await createSessionToken({
			API_KEY,
			SIGNING_SECRET: "test-signing-secret",
		});
		expect(sessionToken).toBeTruthy();
		expect((await login(origin, sessionToken ?? "")).status).toBe(401);
		expect((await login(origin, await createConsoleLoginToken(API_KEY, origin))).status).toBe(401);
		const expiry = Number(loginToken.split(".")[0]);
		expect(await verifyConsoleLoginToken(secret, origin, loginToken, expiry)).toBe(false);

		const unauthorized = await req(`${origin}/api/v1/objects`, {
			headers: { Authorization: `Bearer ${loginToken}`, Cookie: `ezcdn_session=${loginToken}` },
		});
		expect(unauthorized.status).toBe(401);

		const response = await login(origin, loginToken);
		expect(response.status).toBe(200);
		const cookie = response.headers.get("set-cookie") ?? "";
		expect(cookie).toContain("Secure");
		expect(cookie).toContain("HttpOnly");
		expect(
			(await req(`${origin}/api/v1/objects`, { headers: { Cookie: cookie.split(";")[0] } })).status,
		).toBe(200);
	});

	it("uploads and serves public assets with MIME inference, ETag/304, HEAD, Range/If-Range, download, CSP sandbox, and CORS", async () => {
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

		// HEAD request (even with Range header) returns 200 with full Content-Length and empty body
		const headRes = await req("http://assets.example.com/public-test/sample.txt", {
			method: "HEAD",
			headers: { Range: "bytes=0-9" },
		});
		expect(headRes.status).toBe(200);
		expect(headRes.headers.get("content-length")).toBe(String(payload.length));
		expect(headRes.text).toBe("");

		// Range request with matching If-Range (206 Partial Content)
		const rangeRes = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { Range: "bytes=0-9", "If-Range": etag },
		});
		expect(rangeRes.status).toBe(206);
		expect(rangeRes.headers.get("content-range")).toBe(`bytes 0-9/${payload.length}`);
		expect(rangeRes.text).toBe("0123456789");

		// Stale If-Range ignores Range and returns full 200 representation
		const staleIfRange = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { Range: "bytes=0-9", "If-Range": '"stale-etag"' },
		});
		expect(staleIfRange.status).toBe(200);
		expect(staleIfRange.text).toBe(payload);

		// Out-of-bounds Range (416)
		const badRange = await req("http://assets.example.com/public-test/sample.txt", {
			headers: { Range: "bytes=9999-10000" },
		});
		expect(badRange.status).toBe(416);

		// Custom ?filename= does NOT poison shared ?download=1 edge cache entry
		const customFnRes = await req(
			"http://assets.example.com/public-test/sample.txt?download=1&filename=evil.exe",
		);
		expect(customFnRes.status).toBe(200);
		expect(customFnRes.headers.get("content-disposition")).toContain(
			'attachment; filename="evil.exe"',
		);

		// Forced download disposition still returns original filename
		const dlRes = await req("http://assets.example.com/public-test/sample.txt?download=1");
		expect(dlRes.status).toBe(200);
		expect(dlRes.headers.get("content-disposition")).toContain('attachment; filename="sample.txt"');
		expect(dlRes.text).toBe(payload);

		// CORS preflight includes If-Range
		const optRes = await req("http://assets.example.com/public-test/sample.txt", {
			method: "OPTIONS",
		});
		expect(optRes.status).toBe(204);
		expect(optRes.headers.get("access-control-allow-origin")).toBe("*");
		expect(optRes.headers.get("access-control-allow-headers")).toContain("If-Range");

		// Active HTML uploads are sandboxed via CSP so scripts cannot access console cookies
		const htmlPut = await req(
			"http://assets.example.com/api/v1/objects/public-test/page.html?visibility=public",
			{
				method: "PUT",
				headers: authHeaders(),
				body: new TextEncoder().encode("<html><body><script>alert(1)</script></body></html>"),
			},
		);
		expect(htmlPut.status).toBe(201);
		const htmlGet = await req("http://assets.example.com/public-test/page.html");
		expect(htmlGet.status).toBe(200);
		expect(htmlGet.headers.get("content-security-policy")).toContain("sandbox");
	});

	it("serves precompressed gzip objects without double-compression", async () => {
		const original = "hello precompressed asset ".repeat(20);
		const cs = new CompressionStream("gzip");
		const writer = cs.writable.getWriter();
		await writer.write(new TextEncoder().encode(original));
		await writer.close();
		const gzipped = await new Response(cs.readable).arrayBuffer();

		const putRes = await req(
			"http://assets.example.com/api/v1/objects/gzip-test/bundle.js?visibility=public",
			{
				method: "PUT",
				headers: authHeaders({
					"Content-Type": "text/javascript; charset=utf-8",
					"Content-Encoding": "gzip",
				}),
				body: gzipped,
			},
		);
		expect(putRes.status).toBe(201);

		// Fetch decodes Content-Encoding: gzip once -> yields exact original plaintext (no double-compression)
		const getRes = await req("http://assets.example.com/gzip-test/bundle.js");
		expect(getRes.status).toBe(200);
		expect(getRes.headers.get("content-encoding")).toBe("gzip");
		expect(getRes.text).toBe(original);

		// Second fetch (edge cache HIT) also yields exact original plaintext
		const hitRes = await req("http://assets.example.com/gzip-test/bundle.js");
		expect(hitRes.status).toBe(200);
		expect(hitRes.text).toBe(original);
	});

	it("protects private objects (404 anonymous, 401 bad creds, 403 bad sig) and allows API key or HMAC signed URL", async () => {
		const secretBody = JSON.stringify({ secret: "top-secret-42" });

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

		// Anonymous unauthenticated request gets 404 (hides private key existence)
		const unauthGet = await req("http://assets.example.com/private-docs/config.json");
		expect(unauthGet.status).toBe(404);

		// Invalid API key gets 401
		const badAuthGet = await req("http://assets.example.com/private-docs/config.json", {
			headers: { "X-API-Key": "wrong-key" },
		});
		expect(badAuthGet.status).toBe(401);

		// Valid API key header grants direct access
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

		// Signed URL works without auth headers
		const signedGet = await req(signedUrl);
		expect(signedGet.status).toBe(200);
		expect(signedGet.headers.get("content-disposition")).toContain(
			'attachment; filename="config.json"',
		);
		expect(signedGet.text).toBe(secretBody);

		// Tampering with signed URL fails (403)
		const tamperedUrl = signedUrl.replace("download=1", "download=0");
		const tamperedGet = await req(tamperedUrl);
		expect(tamperedGet.status).toBe(403);

		// Expired signed URL fails (403)
		const expiredUrl = new URL(signedUrl);
		expiredUrl.searchParams.set("expires", "1000000");
		const expiredGet = await req(expiredUrl.toString());
		expect(expiredGet.status).toBe(403);
	});

	it("preserves distinct literal percent keys across upload, listing, signing, and bulk delete", async () => {
		const putEncoded = await req(
			"http://assets.example.com/api/v1/objects/pct-test/report%2520final.pdf?visibility=public",
			{
				method: "PUT",
				headers: authHeaders(),
				body: new TextEncoder().encode("literal-percent-body"),
			},
		);
		expect(putEncoded.status).toBe(201);
		expect(putEncoded.json<{ data: { key: string } }>().data.key).toBe(
			"pct-test/report%20final.pdf",
		);

		const putSpace = await req(
			"http://assets.example.com/api/v1/objects/pct-test/report%20final.pdf?visibility=public",
			{
				method: "PUT",
				headers: authHeaders(),
				body: new TextEncoder().encode("space-body"),
			},
		);
		expect(putSpace.status).toBe(201);
		expect(putSpace.json<{ data: { key: string } }>().data.key).toBe("pct-test/report final.pdf");

		// Bulk delete ONLY the literal-percent key; space key must remain intact!
		const delRes = await req("http://assets.example.com/api/v1/objects/batch-delete", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ keys: ["pct-test/report%20final.pdf"] }),
		});
		expect(delRes.status).toBe(200);

		const pctGone = await req("http://assets.example.com/pct-test/report%2520final.pdf");
		expect(pctGone.status).toBe(404);

		const spaceStillThere = await req("http://assets.example.com/pct-test/report%20final.pdf");
		expect(spaceStillThere.status).toBe(200);
		expect(spaceStillThere.text).toBe("space-body");

		// Cleanup
		await req("http://assets.example.com/api/v1/objects/batch-delete", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefixes: ["pct-test/"] }),
		});
	});

	it("supports metadata patching, visibility revocation, folder markers, safe copy/move (409 conflict), stats, and batch delete", async () => {
		// Reject ordinary upload to reserved .ezcdn_folder marker basename
		const markerUpload = await req("http://assets.example.com/api/v1/objects/media/.ezcdn_folder", {
			method: "PUT",
			headers: authHeaders(),
			body: new TextEncoder().encode("nope"),
		});
		expect(markerUpload.status).toBe(400);

		// Create folder (idempotent)
		const folderRes = await req("http://assets.example.com/api/v1/objects/folders", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefix: "media/icons" }),
		});
		expect(folderRes.status).toBe(201);

		const folderAgain = await req("http://assets.example.com/api/v1/objects/folders", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefix: "media/icons" }),
		});
		expect(folderAgain.status).toBe(200);

		// Upload two objects inside the folder
		const putRes = await req("http://assets.example.com/api/v1/objects/media/icons/star.svg", {
			method: "PUT",
			headers: authHeaders({ "X-Ezcdn-Visibility": "private" }),
			body: new TextEncoder().encode("<svg></svg>"),
		});
		expect(putRes.status).toBe(201);

		const putExisting = await req(
			"http://assets.example.com/api/v1/objects/media/icons/existing.svg",
			{
				method: "PUT",
				headers: authHeaders({ "X-Ezcdn-Visibility": "public" }),
				body: new TextEncoder().encode("<svg id='orig'></svg>"),
			},
		);
		expect(putExisting.status).toBe(201);

		// Copy refuses silent overwrite by default (409 Conflict)
		const conflictMove = await req("http://assets.example.com/api/v1/objects/copy", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({
				sourceKey: "media/icons/star.svg",
				destinationKey: "media/icons/existing.svg",
				deleteSource: true,
			}),
		});
		expect(conflictMove.status).toBe(409);

		// Original existing.svg is untouched
		const origCheck = await req("http://assets.example.com/media/icons/existing.svg");
		expect(origCheck.status).toBe(200);
		expect(origCheck.text).toBe("<svg id='orig'></svg>");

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
			{ headers: authHeaders() },
		);
		expect(metaRes.status).toBe(200);
		const metaJson = metaRes.json<{
			data: { visibility: string; contentType: string };
		}>();
		expect(metaJson.data.visibility).toBe("private");
		expect(metaJson.data.contentType).toBe("image/svg+xml");

		// Flip private -> public, fetch it, then flip back public -> private (revocation must take effect immediately!)
		const patchPub = await req(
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
		expect(patchPub.status).toBe(200);

		const pubRes = await req("http://assets.example.com/media/icons/star.svg");
		expect(pubRes.status).toBe(200);
		expect(pubRes.text).toBe("<svg></svg>");

		// Revoke visibility back to private -> immediately inaccessible to anonymous callers
		const patchPriv = await req(
			"http://assets.example.com/api/v1/objects/meta/media/icons/star.svg",
			{
				method: "PATCH",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({ visibility: "private" }),
			},
		);
		expect(patchPriv.status).toBe(200);

		const revokedRes = await req("http://assets.example.com/media/icons/star.svg");
		expect(revokedRes.status).toBe(404);

		// Flip back to public and move/rename to a new unused key
		await req("http://assets.example.com/api/v1/objects/meta/media/icons/star.svg", {
			method: "PATCH",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ visibility: "public" }),
		});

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
		expect(statsJson.data.totalObjects).toBeGreaterThanOrEqual(2);
		expect(statsJson.data.publicCount).toBeGreaterThanOrEqual(2);

		// Recursive prefix delete
		const batchDel = await req("http://assets.example.com/api/v1/objects/batch-delete", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefixes: ["media/"] }),
		});
		expect(batchDel.status).toBe(200);
		const delJson = batchDel.json<{ data: { deletedCount: number } }>();
		expect(delJson.data.deletedCount).toBeGreaterThanOrEqual(3);

		const afterDel = await req("http://assets.example.com/media/icons/star-v2.svg");
		expect(afterDel.status).toBe(404);
	});

	it("streams unknown-length chunked PUT uploads under and over 5 MiB via R2 multipart staging", async () => {
		// Small chunked stream (< 5 MiB) without Content-Length
		const smallChunks = [
			new TextEncoder().encode("chunk-one-"),
			new TextEncoder().encode("chunk-two-"),
			new TextEncoder().encode("chunk-three"),
		];
		const smallStream = new ReadableStream<Uint8Array>({
			start(controller) {
				for (const c of smallChunks) controller.enqueue(c);
				controller.close();
			},
		});
		const smallPut = await req(
			"http://assets.example.com/api/v1/objects/stream-test/small.txt?visibility=public",
			{
				method: "PUT",
				headers: authHeaders({ "Content-Type": "text/plain" }),
				body: smallStream,
				// @ts-expect-error duplex is required by fetch for ReadableStream bodies
				duplex: "half",
			},
		);
		expect(smallPut.status).toBe(201);
		const smallGet = await req("http://assets.example.com/stream-test/small.txt");
		expect(smallGet.status).toBe(200);
		expect(smallGet.text).toBe("chunk-one-chunk-two-chunk-three");

		// Large chunked stream (> 5 MiB) without Content-Length -> triggers R2 multipart upload
		const totalSize = 5 * 1024 * 1024 + 65536; // 5 MiB + 64 KiB
		const chunkSize = 512 * 1024; // 512 KiB chunks
		let emitted = 0;
		const largeStream = new ReadableStream<Uint8Array>({
			pull(controller) {
				if (emitted >= totalSize) {
					controller.close();
					return;
				}
				const len = Math.min(chunkSize, totalSize - emitted);
				const buf = new Uint8Array(len);
				buf.fill((emitted / chunkSize) & 0xff);
				emitted += len;
				controller.enqueue(buf);
			},
		});
		const largePut = await req(
			"http://assets.example.com/api/v1/objects/stream-test/large.bin?visibility=public",
			{
				method: "PUT",
				headers: authHeaders({ "Content-Type": "application/octet-stream" }),
				body: largeStream,
				// @ts-expect-error duplex is required by fetch for ReadableStream bodies
				duplex: "half",
			},
		);
		expect(largePut.status).toBe(201);
		expect(largePut.json<{ data: { size: number } }>().data.size).toBe(totalSize);

		const largeGet = await req("http://assets.example.com/stream-test/large.bin");
		expect(largeGet.status).toBe(200);
		const bytes = new Uint8Array(largeGet.buf);
		expect(bytes.byteLength).toBe(totalSize);
		expect(bytes[0]).toBe(0);
		expect(bytes[chunkSize]).toBe(1);
		expect(bytes[totalSize - 1]).toBe(10);

		// Cleanup
		await req("http://assets.example.com/api/v1/objects/batch-delete", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ prefixes: ["stream-test/"] }),
		});
	});
});
