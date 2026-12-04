import type { Context } from "hono";
import { Hono } from "hono";
import type { HonoContext, Visibility } from "../ctx";
import { getBucket, getConfig, isEveryAppRuntime } from "../ctx";
import { verifySignedRequest } from "../lib/crypto";
import {
	buildObjectUrlPath,
	decodeAndValidateObjectKey,
	decodeBase64UrlKey,
	getKeyBasename,
} from "../lib/keys";
import { buildContentDisposition, inferContentType } from "../lib/mime";
import { getObjectVisibility, isFolderMarkerObject } from "../lib/r2";
import { checkRequestAuth } from "../middleware/auth";

export const CONSOLE_CONTENT_PREFIX = "/api/v1/content";

const SANDBOXED_MEDIA_TYPES = new Set([
	"text/html",
	"application/xhtml+xml",
	"image/svg+xml",
	"text/xml",
	"application/xml",
]);

const ACTIVE_DOCUMENT_CSP =
	"sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'; font-src 'self'";

type WorkerResponseInit = ResponseInit & { encodeBody?: "automatic" | "manual" };

function addVaryHeader(headers: Headers, token: string): void {
	const existing = headers.get("Vary");
	if (!existing) {
		headers.set("Vary", token);
		return;
	}
	const parts = existing
		.split(",")
		.map((p) => p.trim().toLowerCase())
		.filter(Boolean);
	if (!parts.includes(token.toLowerCase())) {
		headers.set("Vary", `${existing}, ${token}`);
	}
}

function applyCorsHeaders(
	headers: Headers,
	requestOrigin: string | undefined,
	allowedOrigins: string,
): void {
	if (allowedOrigins === "*") {
		headers.set("Access-Control-Allow-Origin", "*");
	} else {
		headers.delete("Access-Control-Allow-Origin");
		addVaryHeader(headers, "Origin");
		if (requestOrigin) {
			const list = allowedOrigins
				.split(",")
				.map((o) => o.trim())
				.filter(Boolean);
			if (list.includes(requestOrigin)) {
				headers.set("Access-Control-Allow-Origin", requestOrigin);
			}
		}
	}

	headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
	headers.set(
		"Access-Control-Allow-Headers",
		"Authorization, X-API-Key, Range, If-Range, If-None-Match, If-Modified-Since",
	);
	headers.set(
		"Access-Control-Expose-Headers",
		"ETag, Content-Length, Content-Range, Accept-Ranges, X-Ezcdn-Visibility, X-Ezcdn-Cache",
	);
}

type ByteRange = { start: number; end: number; length: number };

function parseRangeHeader(
	rangeHeader: string,
	totalSize: number,
): { ok: true; range: ByteRange } | { ok: false } {
	if (totalSize <= 0) return { ok: false };
	const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
	if (!match) return { ok: false };

	const [, startStr, endStr] = match;
	if (!startStr && !endStr) return { ok: false };

	let start: number;
	let end: number;

	if (!startStr && endStr) {
		const suffix = Number(endStr);
		if (!Number.isInteger(suffix) || suffix <= 0) return { ok: false };
		start = Math.max(0, totalSize - suffix);
		end = totalSize - 1;
	} else {
		start = Number(startStr);
		end = endStr ? Number(endStr) : totalSize - 1;
		if (!Number.isInteger(start) || !Number.isInteger(end)) return { ok: false };
		if (start < 0 || start >= totalSize) return { ok: false };
		end = Math.min(end, totalSize - 1);
		if (end < start) return { ok: false };
	}

	return {
		ok: true,
		range: { start, end, length: end - start + 1 },
	};
}

function normalizeEtag(tag: string): string {
	return tag.trim().replace(/^W\//i, "");
}

function matchesIfNoneMatch(header: string | undefined, httpEtag: string): boolean {
	if (!header) return false;
	const trimmed = header.trim();
	if (trimmed === "*") return true;

	const target = normalizeEtag(httpEtag);
	return trimmed.split(",").some((part) => normalizeEtag(part) === target);
}

function matchesIfModifiedSince(header: string | undefined, uploaded: Date): boolean {
	if (!header) return false;
	const parsed = Date.parse(header);
	if (Number.isNaN(parsed)) return false;
	return Math.floor(uploaded.getTime() / 1000) <= Math.floor(parsed / 1000);
}

/**
 * RFC 9110 Section 13.1.5: evaluate `If-Range` validator.
 * Returns true if the Range request should be honored, false if the full 200 representation must be sent.
 */
function matchesIfRange(header: string | undefined, object: R2Object): boolean {
	if (!header) return true;
	const trimmed = header.trim();
	if (!trimmed) return true;

	// Weak ETags are never valid for If-Range strong comparison
	if (trimmed.startsWith("W/") || trimmed.startsWith("w/")) {
		return false;
	}

	if (trimmed.startsWith('"')) {
		return trimmed === object.httpEtag;
	}

	const parsed = Date.parse(trimmed);
	if (Number.isNaN(parsed)) return false;
	return Math.floor(object.uploaded.getTime() / 1000) === Math.floor(parsed / 1000);
}

function isSandboxedMediaType(contentType: string): boolean {
	const mediaType = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
	return SANDBOXED_MEDIA_TYPES.has(mediaType);
}

function buildObjectHeaders(
	object: R2Object,
	key: string,
	visibility: Visibility,
	publicCacheControl: string,
	url: URL,
	requestOrigin: string | undefined,
	allowedOrigins: string,
): Headers {
	const headers = new Headers();
	const contentType = inferContentType(key, object.httpMetadata?.contentType);
	headers.set("Content-Type", contentType);
	headers.set("ETag", object.httpEtag);
	headers.set("Last-Modified", object.uploaded.toUTCString());
	headers.set("Accept-Ranges", "bytes");
	headers.set("X-Content-Type-Options", "nosniff");
	headers.set("X-Ezcdn-Visibility", visibility);

	if (isSandboxedMediaType(contentType)) {
		headers.set("Content-Security-Policy", ACTIVE_DOCUMENT_CSP);
	}

	if (object.httpMetadata?.contentEncoding) {
		headers.set("Content-Encoding", object.httpMetadata.contentEncoding);
	}
	if (object.httpMetadata?.contentLanguage) {
		headers.set("Content-Language", object.httpMetadata.contentLanguage);
	}

	if (visibility === "private") {
		headers.set("Cache-Control", "private, no-store");
	} else {
		headers.set("Cache-Control", object.httpMetadata?.cacheControl || publicCacheControl);
	}

	if (url.searchParams.get("download") === "1") {
		const filename = url.searchParams.get("filename")?.trim() || getKeyBasename(key);
		headers.set("Content-Disposition", buildContentDisposition("attachment", filename));
	} else if (object.httpMetadata?.contentDisposition) {
		headers.set("Content-Disposition", object.httpMetadata.contentDisposition);
	}

	applyCorsHeaders(headers, requestOrigin, allowedOrigins);
	return headers;
}

function notFoundResponse(requestOrigin: string | undefined, allowedOrigins: string): Response {
	const headers = new Headers({
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "private, no-store",
	});
	applyCorsHeaders(headers, requestOrigin, allowedOrigins);
	return new Response(JSON.stringify({ success: false, error: "Object not found" }), {
		status: 404,
		headers,
	});
}

async function authorizePrivateObject(
	ctx: Context<HonoContext>,
	key: string,
	url: URL,
	requestOrigin: string | undefined,
	allowedOrigins: string,
): Promise<Response | null> {
	const isEveryApp = isEveryAppRuntime(ctx.env);
	const signedCheck = await verifySignedRequest(ctx.env, key, url);
	if (signedCheck.valid) {
		return null;
	}

	if (!isEveryApp && (signedCheck.reason === "expired" || signedCheck.reason === "invalid")) {
		const headers = new Headers({
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "private, no-store",
		});
		applyCorsHeaders(headers, requestOrigin, allowedOrigins);
		const message =
			signedCheck.reason === "expired" ? "Signed URL has expired" : "Invalid signed URL signature";
		return new Response(JSON.stringify({ success: false, error: message }), {
			status: 403,
			headers,
		});
	}

	const auth = await checkRequestAuth(ctx);
	if (auth.authorized) {
		return null;
	}

	// EveryApp callers without valid access receive the same response as a missing key.
	// In standalone mode, retain 401 for callers who supplied API credentials.
	const presentedCredentials = Boolean(
		ctx.req.header("authorization") || ctx.req.header("x-api-key"),
	);
	if (isEveryApp || !presentedCredentials) {
		return notFoundResponse(requestOrigin, allowedOrigins);
	}

	const headers = new Headers({
		"Content-Type": "application/json; charset=utf-8",
		"Cache-Control": "private, no-store",
	});
	applyCorsHeaders(headers, requestOrigin, allowedOrigins);
	return new Response(
		JSON.stringify({
			success: false,
			error: "Authentication or valid signed URL required to access private object",
		}),
		{ status: 401, headers },
	);
}

function getEdgeCache(): Cache | null {
	try {
		const cacheStorage = caches as unknown as { default?: Cache };
		return cacheStorage?.default ?? null;
	} catch {
		return null;
	}
}

function buildManualBodyInit(
	status: number,
	headers: Headers,
	hasContentEncoding: boolean,
): WorkerResponseInit {
	return hasContentEncoding ? { status, headers, encodeBody: "manual" } : { status, headers };
}

async function handleServe(
	ctx: Context<HonoContext>,
	isHead: boolean,
	stripPrefix = "",
): Promise<Response> {
	const config = getConfig(ctx.env);
	const url = new URL(ctx.req.url);
	const requestOrigin = ctx.req.header("origin");

	let rawPath = url.pathname;
	if (stripPrefix && rawPath.startsWith(`${stripPrefix}/`)) {
		rawPath = rawPath.slice(stripPrefix.length);
	} else if (stripPrefix && rawPath === stripPrefix) {
		rawPath = "";
	}

	const isConsoleContent = stripPrefix === CONSOLE_CONTENT_PREFIX;
	const keyCheck =
		(stripPrefix === "/o" || isConsoleContent) && rawPath.startsWith("/_b64/")
			? decodeBase64UrlKey(rawPath.slice("/_b64/".length))
			: decodeAndValidateObjectKey(rawPath);

	if (!keyCheck.ok) {
		const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
		applyCorsHeaders(headers, requestOrigin, config.corsAllowedOrigins);
		return new Response(JSON.stringify({ success: false, error: keyCheck.error }), {
			status: 400,
			headers,
		});
	}

	const key = keyCheck.key;
	const bucket = getBucket(ctx.env);

	// Always check live object metadata via head() first.
	// This guarantees global visibility revocation across PoPs and avoids opening
	// body streams on unauthorized, 404, 304, HEAD, or 416 requests.
	const head = await bucket.head(key);
	if (!head || isFolderMarkerObject(head)) {
		return notFoundResponse(requestOrigin, config.corsAllowedOrigins);
	}

	const visibility = getObjectVisibility(head, config.defaultVisibility);
	if (visibility === "private" && !isConsoleContent) {
		const denied = await authorizePrivateObject(
			ctx,
			key,
			url,
			requestOrigin,
			config.corsAllowedOrigins,
		);
		if (denied) return denied;
	}

	const ifNoneMatch = ctx.req.header("if-none-match");
	const ifModifiedSince = ctx.req.header("if-modified-since");
	const headers = buildObjectHeaders(
		head,
		key,
		visibility,
		config.publicCacheControl,
		url,
		requestOrigin,
		config.corsAllowedOrigins,
	);
	if (isConsoleContent) headers.set("Cache-Control", "private, no-store");
	const hasContentEncoding = Boolean(head.httpMetadata?.contentEncoding);

	if (
		matchesIfNoneMatch(ifNoneMatch, head.httpEtag) ||
		(!ifNoneMatch && matchesIfModifiedSince(ifModifiedSince, head.uploaded))
	) {
		return new Response(null, { status: 304, headers });
	}

	if (isHead) {
		headers.set("Content-Length", String(head.size));
		return new Response(null, { status: 200, headers });
	}

	// Range request handling (honored only when If-Range strongly matches)
	const rangeHeader = ctx.req.header("range");
	const ifRangeHeader = ctx.req.header("if-range");
	const shouldHonorRange = Boolean(rangeHeader) && matchesIfRange(ifRangeHeader, head);

	if (shouldHonorRange && rangeHeader) {
		const parsedRange = parseRangeHeader(rangeHeader, head.size);
		if (!parsedRange.ok) {
			headers.set("Content-Range", `bytes */${head.size}`);
			return new Response(null, { status: 416, headers });
		}

		const { start, end, length } = parsedRange.range;
		const rangedObj = await bucket.get(key, {
			range: { offset: start, length },
			onlyIf: { etagMatches: head.etag },
		});
		if (!rangedObj || !("body" in rangedObj) || !rangedObj.body) {
			return notFoundResponse(requestOrigin, config.corsAllowedOrigins);
		}
		if (
			visibility === "public" &&
			getObjectVisibility(rangedObj, config.defaultVisibility) === "private"
		) {
			await rangedObj.body.cancel().catch(() => {});
			return notFoundResponse(requestOrigin, config.corsAllowedOrigins);
		}

		headers.set("Content-Range", `bytes ${start}-${end}/${head.size}`);
		headers.set("Content-Length", String(length));
		headers.set("X-Ezcdn-Cache", "BYPASS");
		return new Response(rangedObj.body, buildManualBodyInit(206, headers, hasContentEncoding));
	}

	// Content-addressed (R2 object-version-keyed) Edge Cache lookup for verified public objects.
	// Using `head.version` ensures re-uploads of identical bytes with new HTTP headers or after
	// deletion never reuse stale cached headers.
	const hasCustomFilename = url.searchParams.has("filename");
	const edgeCache =
		visibility === "public" && !isConsoleContent && !hasContentEncoding && !hasCustomFilename
			? getEdgeCache()
			: null;
	const canonicalPath = buildObjectUrlPath(key, stripPrefix);
	const cacheUrl = new URL(`${url.origin}${canonicalPath}`);
	if (url.searchParams.get("download") === "1") {
		cacheUrl.searchParams.set("download", "1");
	}
	cacheUrl.searchParams.set("v", head.version);
	const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });

	if (edgeCache) {
		try {
			const cached = await edgeCache.match(cacheKey);
			if (cached) {
				const hitHeaders = new Headers(cached.headers);
				hitHeaders.set("X-Ezcdn-Cache", "HIT");
				applyCorsHeaders(hitHeaders, requestOrigin, config.corsAllowedOrigins);
				return new Response(
					cached.body,
					buildManualBodyInit(cached.status, hitHeaders, hasContentEncoding),
				);
			}
		} catch {
			// Fall through to R2 on cache error
		}
	}

	// Full GET body pinned to the exact ETag verified by head() (prevents TOCTOU replacement leaks)
	const object = await bucket.get(key, {
		onlyIf: { etagMatches: head.etag },
	});
	if (!object || !("body" in object) || !object.body) {
		return notFoundResponse(requestOrigin, config.corsAllowedOrigins);
	}

	if (
		visibility === "public" &&
		getObjectVisibility(object, config.defaultVisibility) === "private"
	) {
		await object.body.cancel().catch(() => {});
		return notFoundResponse(requestOrigin, config.corsAllowedOrigins);
	}

	headers.set("Content-Length", String(object.size));
	headers.set("X-Ezcdn-Cache", visibility === "public" ? "MISS" : "PRIVATE");

	const response = new Response(object.body, buildManualBodyInit(200, headers, hasContentEncoding));

	if (edgeCache && visibility === "public") {
		const cacheable = response.clone();
		try {
			ctx.executionCtx.waitUntil(edgeCache.put(cacheKey, cacheable));
		} catch {
			// Ignore when executionCtx is unavailable in direct unit invocations
		}
	}

	return response;
}

export function createServeRoute(stripPrefix = ""): Hono<HonoContext> {
	const app = new Hono<HonoContext>();

	app.options("/*", (ctx) => {
		const config = getConfig(ctx.env);
		const headers = new Headers();
		applyCorsHeaders(headers, ctx.req.header("origin"), config.corsAllowedOrigins);
		headers.set("Access-Control-Max-Age", "86400");
		return new Response(null, { status: 204, headers });
	});

	// Detect HEAD from the raw request method because Hono dispatches HEAD through GET handlers.
	app.get("/*", (ctx) => handleServe(ctx, ctx.req.raw.method === "HEAD", stripPrefix));

	return app;
}

export const serve = createServeRoute();
