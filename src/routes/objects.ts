import { Hono } from "hono";
import { z } from "zod";
import type { HonoContext, Visibility } from "../ctx";
import { getBucket, getConfig, parseVisibility, resolveBaseUrl } from "../ctx";
import { createSignedToken } from "../lib/crypto";
import {
	buildObjectUrlPath,
	decodeAndValidateObjectKey,
	validateObjectKey,
	validatePrefix,
} from "../lib/keys";
import { inferContentType } from "../lib/mime";
import {
	copyR2Object,
	deleteByPrefix,
	FOLDER_MARKER_KEY,
	getObjectVisibility,
	isFolderMarkerObject,
	purgeEdgeCache,
	serializeR2Object,
	VISIBILITY_META_KEY,
} from "../lib/r2";

const visibilitySchema = z.enum(["public", "private"]);

const createFolderSchema = z.object({
	prefix: z.string().min(1, "Folder path is required"),
});

const copyObjectSchema = z.object({
	sourceKey: z.string().min(1, "sourceKey is required"),
	destinationKey: z.string().min(1, "destinationKey is required"),
	deleteSource: z.boolean().optional().default(false),
	overwrite: z.boolean().optional().default(false),
	visibility: visibilitySchema.optional(),
});

const batchDeleteSchema = z.object({
	keys: z.array(z.string().min(1)).optional().default([]),
	prefixes: z.array(z.string().min(1)).optional().default([]),
});

const signUrlSchema = z.object({
	key: z.string().min(1, "key is required"),
	expiresIn: z.number().int().min(10).max(2592000).optional().default(3600),
	download: z.boolean().optional().default(false),
	filename: z.string().max(255).optional(),
});

const patchMetadataSchema = z.object({
	visibility: visibilitySchema.optional(),
	httpMetadata: z
		.object({
			contentType: z.string().max(255).optional(),
			cacheControl: z.string().max(255).optional(),
			contentDisposition: z.string().max(512).optional(),
			contentEncoding: z.string().max(128).optional(),
			contentLanguage: z.string().max(128).optional(),
		})
		.optional(),
	customMetadata: z.record(z.string().min(1).max(128), z.string().max(2048)).optional(),
});

function extractPathRemainder(requestUrl: string, marker: string): string {
	const pathname = new URL(requestUrl).pathname;
	const idx = pathname.indexOf(marker);
	if (idx === -1) return "";
	return pathname.slice(idx + marker.length);
}

function parseCustomMetadataHeader(raw: string | undefined | null): Record<string, string> | null {
	if (!raw?.trim()) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return null;
		}
		const result: Record<string, string> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (!k.trim()) continue;
			result[k.trim()] = String(v);
		}
		return result;
	} catch {
		return null;
	}
}

function categorizeMime(contentType: string): string {
	const ct = contentType.toLowerCase();
	if (ct.startsWith("image/")) return "images";
	if (ct.startsWith("video/")) return "video";
	if (ct.startsWith("audio/")) return "audio";
	if (
		ct === "application/pdf" ||
		ct.includes("document") ||
		ct.includes("spreadsheet") ||
		ct.includes("presentation") ||
		ct.startsWith("text/markdown") ||
		ct.startsWith("text/csv")
	) {
		return "documents";
	}
	if (
		ct.startsWith("text/") ||
		ct.includes("json") ||
		ct.includes("javascript") ||
		ct.includes("xml") ||
		ct.includes("yaml") ||
		ct.includes("wasm")
	) {
		return "code";
	}
	return "other";
}

const R2_MIN_PART_SIZE = 5 * 1024 * 1024; // 5 MiB (R2 minimum & uniform non-final multipart part size)

/**
 * Streams an unknown-length request body into R2 with bounded ~5 MiB peak memory.
 * Uses R2 multipart upload when payload reaches 5 MiB (all non-final parts exact 5 MiB)
 * and aborts multipart staging on size overflow or error.
 */
async function uploadUnknownLengthStream(
	bucket: R2Bucket,
	key: string,
	body: ReadableStream<Uint8Array> | null,
	maxUploadSize: number,
	options: { httpMetadata: R2HTTPMetadata; customMetadata: Record<string, string> },
): Promise<{ status: "ok"; object: R2Object } | { status: "too_large" } | { status: "error" }> {
	if (!body) {
		const res = await bucket.put(key, new Uint8Array(0), options);
		return res ? { status: "ok", object: res } : { status: "error" };
	}

	const reader = body.getReader();
	const state: { multipart: R2MultipartUpload | null } = { multipart: null };
	const uploadedParts: R2UploadedPart[] = [];
	let partNumber = 1;
	const pendingChunks: Uint8Array[] = [];
	let pendingBytes = 0;
	let totalBytes = 0;

	const takeBytes = (limit: number): Uint8Array => {
		if (pendingChunks.length === 1 && pendingChunks[0].byteLength === limit) {
			const single = pendingChunks.pop();
			if (single) {
				pendingBytes = 0;
				return single;
			}
		}
		const out = new Uint8Array(limit);
		let offset = 0;
		while (offset < limit && pendingChunks.length > 0) {
			const head = pendingChunks[0];
			const need = limit - offset;
			if (head.byteLength <= need) {
				out.set(head, offset);
				offset += head.byteLength;
				pendingChunks.shift();
			} else {
				out.set(head.subarray(0, need), offset);
				pendingChunks[0] = head.subarray(need);
				offset += need;
			}
		}
		pendingBytes -= offset;
		return out;
	};

	const flushPart = async (size: number) => {
		if (!state.multipart) {
			state.multipart = await bucket.createMultipartUpload(key, options);
		}
		const partData = takeBytes(size);
		const uploaded = await state.multipart.uploadPart(partNumber++, partData);
		uploadedParts.push(uploaded);
	};

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || value.byteLength === 0) continue;

			totalBytes += value.byteLength;
			if (totalBytes > maxUploadSize) {
				await reader.cancel().catch(() => {});
				if (state.multipart) await state.multipart.abort().catch(() => {});
				return { status: "too_large" };
			}

			pendingChunks.push(value);
			pendingBytes += value.byteLength;

			while (pendingBytes >= R2_MIN_PART_SIZE) {
				await flushPart(R2_MIN_PART_SIZE);
			}
		}

		if (state.multipart) {
			if (pendingBytes > 0) {
				await flushPart(pendingBytes);
			}
			const completed = await state.multipart.complete(uploadedParts);
			return { status: "ok", object: completed };
		}

		// Under 5 MiB: single put (bounded at < 5 MiB)
		const payload = pendingBytes === 0 ? new Uint8Array(0) : takeBytes(pendingBytes);
		const putResult = await bucket.put(key, payload, options);
		return putResult ? { status: "ok", object: putResult } : { status: "error" };
	} catch {
		await reader.cancel().catch(() => {});
		if (state.multipart) await state.multipart.abort().catch(() => {});
		return { status: "error" };
	} finally {
		reader.releaseLock();
	}
}

const objects = new Hono<HonoContext>();

// List objects and virtual folders
objects.get("/", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	const rawPrefix = ctx.req.query("prefix") ?? "";
	const prefixCheck = validatePrefix(rawPrefix);
	if (!prefixCheck.ok) {
		return ctx.json({ success: false, error: prefixCheck.error }, 400);
	}

	const delimiterParam = ctx.req.query("delimiter");
	const delimiter = delimiterParam === undefined ? "/" : delimiterParam;
	const cursor = ctx.req.query("cursor") || undefined;
	const rawLimit = Number(ctx.req.query("limit") ?? 100);
	const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 1000) : 100;
	const visibilityFilter = ctx.req.query("visibility")?.toLowerCase() ?? "all";
	const search = ctx.req.query("search")?.trim().toLowerCase() ?? "";

	if (
		visibilityFilter !== "all" &&
		visibilityFilter !== "public" &&
		visibilityFilter !== "private"
	) {
		return ctx.json(
			{
				success: false,
				error: "Invalid visibility filter. Must be 'all', 'public', or 'private'.",
			},
			400,
		);
	}

	const listed = await getBucket(ctx.env).list({
		prefix: prefixCheck.key || undefined,
		delimiter: delimiter || undefined,
		cursor,
		limit,
		include: ["httpMetadata", "customMetadata"],
	});

	let folders = (listed.delimitedPrefixes ?? []).map((p) => {
		const trimmed = p.replace(/\/+$/, "");
		const name = trimmed.slice(trimmed.lastIndexOf("/") + 1);
		return { prefix: p, name };
	});

	let serialized = listed.objects
		.filter((obj) => !isFolderMarkerObject(obj))
		.map((obj) =>
			serializeR2Object(obj, baseUrl, config.defaultVisibility, config.objectUrlPrefix),
		);

	if (visibilityFilter !== "all") {
		serialized = serialized.filter((item) => item.visibility === visibilityFilter);
	}

	if (search) {
		serialized = serialized.filter((item) => item.key.toLowerCase().includes(search));
		folders = folders.filter((f) => f.prefix.toLowerCase().includes(search));
	}

	return ctx.json({
		success: true,
		data: {
			prefix: prefixCheck.key,
			delimiter,
			folders,
			objects: serialized,
			truncated: listed.truncated,
			cursor: listed.truncated ? listed.cursor : null,
		},
	});
});

// Upload via multipart/form-data
objects.post("/", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	if (config.maxUploadSize === 0) {
		return ctx.json({ success: false, error: "Uploads are disabled by MAX_UPLOAD_SIZE" }, 413);
	}

	let formData: FormData;
	try {
		formData = await ctx.req.formData();
	} catch {
		return ctx.json({ success: false, error: "Expected multipart/form-data payload" }, 400);
	}

	const fileEntry = formData.get("file");
	if (!fileEntry || typeof fileEntry === "string") {
		return ctx.json({ success: false, error: "Missing 'file' field in multipart upload" }, 400);
	}
	const file = fileEntry as File;

	if (file.size > config.maxUploadSize) {
		return ctx.json(
			{
				success: false,
				error: `File exceeds maximum upload size of ${config.maxUploadSize} bytes`,
			},
			413,
		);
	}

	const explicitKey = formData.get("key")?.toString().trim();
	const prefixRaw = formData.get("prefix")?.toString().trim() ?? "";

	let candidateKey = explicitKey;
	if (!candidateKey) {
		const safePrefix = prefixRaw.replace(/^\/+/, "").replace(/\/+$/, "");
		const filename = file.name?.trim() || "unnamed";
		candidateKey = safePrefix ? `${safePrefix}/${filename}` : filename;
	}

	const keyCheck = validateObjectKey(candidateKey, { rejectFolderMarkerBasename: true });
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	const visibilityInput = formData.get("visibility")?.toString();
	let visibility: Visibility = config.defaultVisibility;
	if (visibilityInput) {
		const parsed = parseVisibility(visibilityInput);
		if (!parsed) {
			return ctx.json(
				{ success: false, error: "Invalid visibility. Must be 'public' or 'private'." },
				400,
			);
		}
		visibility = parsed;
	}

	const customMetaRaw = formData.get("customMetadata")?.toString();
	const customMetadata = parseCustomMetadataHeader(customMetaRaw);
	if (customMetadata === null) {
		return ctx.json({ success: false, error: "customMetadata must be a valid JSON object" }, 400);
	}
	customMetadata[VISIBILITY_META_KEY] = visibility;

	const contentTypeOverride = formData.get("contentType")?.toString().trim();
	const cacheControl = formData.get("cacheControl")?.toString().trim();
	const contentDisposition = formData.get("contentDisposition")?.toString().trim();

	const httpMetadata: R2HTTPMetadata = {
		contentType: inferContentType(keyCheck.key, contentTypeOverride || file.type),
		...(cacheControl ? { cacheControl } : {}),
		...(contentDisposition ? { contentDisposition } : {}),
	};

	const previous = await getBucket(ctx.env).head(keyCheck.key);
	const putResult = await getBucket(ctx.env).put(keyCheck.key, file.stream(), {
		httpMetadata,
		customMetadata,
	});

	if (!putResult) {
		return ctx.json({ success: false, error: "Failed to store object in R2" }, 500);
	}

	await purgeEdgeCache(baseUrl, keyCheck.key, previous?.version);

	return ctx.json(
		{
			success: true,
			data: serializeR2Object(putResult, baseUrl, config.defaultVisibility, config.objectUrlPrefix),
		},
		201,
	);
});

// Create a virtual folder marker (never overwrites existing non-marker files)
objects.post("/folders", async (ctx) => {
	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = createFolderSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid folder path" },
			400,
		);
	}

	const normalized = validateObjectKey(parsed.data.prefix, { allowTrailingSlash: true });
	if (!normalized.ok) {
		return ctx.json({ success: false, error: normalized.error }, 400);
	}

	const folderPrefix = normalized.key.endsWith("/") ? normalized.key : `${normalized.key}/`;
	const markerKey = `${folderPrefix}${FOLDER_MARKER_KEY}`;
	const bucket = getBucket(ctx.env);

	const existing = await bucket.head(markerKey);
	if (existing) {
		if (isFolderMarkerObject(existing)) {
			return ctx.json({ success: true, data: { prefix: folderPrefix } }, 200);
		}
		return ctx.json(
			{
				success: false,
				error: `Cannot create folder marker: a non-marker object already exists at '${markerKey}'`,
			},
			409,
		);
	}

	const putResult = await bucket.put(markerKey, new Uint8Array(0), {
		httpMetadata: { contentType: "application/x-directory" },
		customMetadata: {
			[VISIBILITY_META_KEY]: "private",
			folderMarker: "true",
		},
		onlyIf: { etagDoesNotMatch: "*" },
	});

	if (!putResult) {
		return ctx.json({ success: false, error: "Folder marker conflict" }, 409);
	}

	return ctx.json({ success: true, data: { prefix: folderPrefix } }, 201);
});

// Copy or move/rename an object (refuses overwriting existing destination unless overwrite=true)
objects.post("/copy", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = copyObjectSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" },
			400,
		);
	}

	const srcCheck = validateObjectKey(parsed.data.sourceKey);
	if (!srcCheck.ok) {
		return ctx.json({ success: false, error: `Invalid sourceKey: ${srcCheck.error}` }, 400);
	}
	const dstCheck = validateObjectKey(parsed.data.destinationKey, {
		rejectFolderMarkerBasename: true,
	});
	if (!dstCheck.ok) {
		return ctx.json({ success: false, error: `Invalid destinationKey: ${dstCheck.error}` }, 400);
	}

	const bucket = getBucket(ctx.env);
	const prevSrc = await bucket.head(srcCheck.key);
	const prevDst = await bucket.head(dstCheck.key);

	const result = await copyR2Object(bucket, srcCheck.key, dstCheck.key, {
		...(parsed.data.visibility
			? { customMetadata: { [VISIBILITY_META_KEY]: parsed.data.visibility } }
			: {}),
		onlyIfNotExists: !parsed.data.overwrite,
	});

	if (result.status === "not_found") {
		return ctx.json({ success: false, error: "Source object not found" }, 404);
	}
	if (result.status === "conflict") {
		return ctx.json(
			{
				success: false,
				error: `Destination '${dstCheck.key}' already exists. Pass overwrite: true to replace it.`,
			},
			409,
		);
	}

	if (parsed.data.deleteSource && srcCheck.key !== dstCheck.key) {
		await bucket.delete(srcCheck.key);
		await purgeEdgeCache(baseUrl, srcCheck.key, prevSrc?.version);
	}
	await purgeEdgeCache(baseUrl, dstCheck.key, prevDst?.version);

	return ctx.json({
		success: true,
		data: serializeR2Object(
			result.object,
			baseUrl,
			config.defaultVisibility,
			config.objectUrlPrefix,
		),
	});
});

// Batch delete literal keys and/or recursive prefixes
objects.post("/batch-delete", async (ctx) => {
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = batchDeleteSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" },
			400,
		);
	}

	const { keys, prefixes } = parsed.data;
	if (keys.length === 0 && prefixes.length === 0) {
		return ctx.json({ success: false, error: "Provide at least one key or prefix to delete" }, 400);
	}

	const normalizedKeys: string[] = [];
	for (const k of keys) {
		const check = validateObjectKey(k);
		if (!check.ok) {
			return ctx.json({ success: false, error: `Invalid key '${k}': ${check.error}` }, 400);
		}
		normalizedKeys.push(check.key);
	}

	const normalizedPrefixes: string[] = [];
	for (const p of prefixes) {
		const check = validateObjectKey(p, { allowTrailingSlash: true });
		if (!check.ok) {
			return ctx.json({ success: false, error: `Invalid prefix '${p}': ${check.error}` }, 400);
		}
		normalizedPrefixes.push(check.key.endsWith("/") ? check.key : `${check.key}/`);
	}

	const deletedKeys: string[] = [];

	for (let i = 0; i < normalizedKeys.length; i += 1000) {
		const chunk = normalizedKeys.slice(i, i + 1000);
		await getBucket(ctx.env).delete(chunk);
		deletedKeys.push(...chunk);
	}

	for (const prefix of normalizedPrefixes) {
		const removed = await deleteByPrefix(getBucket(ctx.env), prefix);
		deletedKeys.push(...removed);
	}

	await Promise.all(deletedKeys.slice(0, 50).map((key) => purgeEdgeCache(baseUrl, key)));

	return ctx.json({
		success: true,
		data: {
			deletedCount: deletedKeys.length,
			deletedKeys,
		},
	});
});

// Generate a time-limited HMAC signed URL for a private (or public) object
objects.post("/sign", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = signUrlSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid request" },
			400,
		);
	}

	const keyCheck = validateObjectKey(parsed.data.key);
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	const head = await getBucket(ctx.env).head(keyCheck.key);
	if (!head) {
		return ctx.json({ success: false, error: "Object not found" }, 404);
	}

	const expires = Math.floor(Date.now() / 1000) + parsed.data.expiresIn;
	const sig = await createSignedToken(ctx.env, {
		key: keyCheck.key,
		expires,
		download: parsed.data.download,
		filename: parsed.data.filename,
	});

	if (!sig) {
		return ctx.json(
			{ success: false, error: "Signing secret is not configured (set API_KEY or SIGNING_SECRET)" },
			503,
		);
	}

	const url = new URL(`${baseUrl}${buildObjectUrlPath(keyCheck.key, config.objectUrlPrefix)}`);
	url.searchParams.set("expires", String(expires));
	if (parsed.data.download) {
		url.searchParams.set("download", "1");
	}
	if (parsed.data.filename) {
		url.searchParams.set("filename", parsed.data.filename);
	}
	url.searchParams.set("sig", sig);

	return ctx.json({
		success: true,
		data: {
			key: keyCheck.key,
			url: url.toString(),
			expiresAt: new Date(expires * 1000).toISOString(),
			expiresIn: parsed.data.expiresIn,
		},
	});
});

// Inspect object metadata via R2.head() (no body egress)
objects.get("/meta/*", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	const rawKey = extractPathRemainder(ctx.req.url, "/objects/meta/");
	const keyCheck = decodeAndValidateObjectKey(rawKey);
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	const head = await getBucket(ctx.env).head(keyCheck.key);
	if (!head) {
		return ctx.json({ success: false, error: "Object not found" }, 404);
	}

	return ctx.json({
		success: true,
		data: serializeR2Object(head, baseUrl, config.defaultVisibility, config.objectUrlPrefix),
	});
});

// Update object visibility, HTTP metadata, and/or custom metadata
objects.patch("/meta/*", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	const rawKey = extractPathRemainder(ctx.req.url, "/objects/meta/");
	const keyCheck = decodeAndValidateObjectKey(rawKey);
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = patchMetadataSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid metadata payload" },
			400,
		);
	}

	const existing = await getBucket(ctx.env).head(keyCheck.key);
	if (!existing) {
		return ctx.json({ success: false, error: "Object not found" }, 404);
	}

	const currentVisibility = getObjectVisibility(existing, config.defaultVisibility);
	const nextVisibility = parsed.data.visibility ?? currentVisibility;

	const nextCustomMetadata: Record<string, string> = parsed.data.customMetadata
		? { ...parsed.data.customMetadata }
		: { ...(existing.customMetadata ?? {}) };
	nextCustomMetadata[VISIBILITY_META_KEY] = nextVisibility;

	const nextHttpMetadata: R2HTTPMetadata = {
		...(existing.httpMetadata ?? {}),
	};
	if (parsed.data.httpMetadata) {
		const hm = parsed.data.httpMetadata;
		if (hm.contentType !== undefined) {
			nextHttpMetadata.contentType = hm.contentType.trim() || undefined;
		}
		if (hm.cacheControl !== undefined) {
			nextHttpMetadata.cacheControl = hm.cacheControl.trim() || undefined;
		}
		if (hm.contentDisposition !== undefined) {
			nextHttpMetadata.contentDisposition = hm.contentDisposition.trim() || undefined;
		}
		if (hm.contentEncoding !== undefined) {
			nextHttpMetadata.contentEncoding = hm.contentEncoding.trim() || undefined;
		}
		if (hm.contentLanguage !== undefined) {
			nextHttpMetadata.contentLanguage = hm.contentLanguage.trim() || undefined;
		}
	}

	const updated = await copyR2Object(getBucket(ctx.env), keyCheck.key, keyCheck.key, {
		httpMetadata: nextHttpMetadata,
		customMetadata: nextCustomMetadata,
		replaceHttpMetadata: true,
		replaceCustomMetadata: true,
		onlyIfEtagMatches: existing.etag,
	});

	if (updated.status === "not_found") {
		return ctx.json({ success: false, error: "Object not found" }, 404);
	}
	if (updated.status === "conflict") {
		return ctx.json(
			{
				success: false,
				error: "Object was modified concurrently during metadata update; please retry.",
			},
			409,
		);
	}

	await purgeEdgeCache(baseUrl, keyCheck.key, existing.version);

	return ctx.json({
		success: true,
		data: serializeR2Object(
			updated.object,
			baseUrl,
			config.defaultVisibility,
			config.objectUrlPrefix,
		),
	});
});

// Raw PUT upload by key
objects.put("/*", async (ctx) => {
	const config = getConfig(ctx.env);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	const rawKey = extractPathRemainder(ctx.req.url, "/objects/");
	const keyCheck = decodeAndValidateObjectKey(rawKey, { rejectFolderMarkerBasename: true });
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	if (config.maxUploadSize === 0) {
		return ctx.json({ success: false, error: "Uploads are disabled by MAX_UPLOAD_SIZE" }, 413);
	}

	const contentLengthHeader = ctx.req.header("content-length");
	if (contentLengthHeader) {
		const len = Number(contentLengthHeader);
		if (Number.isFinite(len) && len > config.maxUploadSize) {
			return ctx.json(
				{
					success: false,
					error: `Payload exceeds maximum upload size of ${config.maxUploadSize} bytes`,
				},
				413,
			);
		}
	}

	const visibilityRaw = ctx.req.query("visibility") ?? ctx.req.header("x-ezcdn-visibility");
	let visibility: Visibility = config.defaultVisibility;
	if (visibilityRaw) {
		const parsed = parseVisibility(visibilityRaw);
		if (!parsed) {
			return ctx.json(
				{ success: false, error: "Invalid visibility. Must be 'public' or 'private'." },
				400,
			);
		}
		visibility = parsed;
	}

	const customMetadata = parseCustomMetadataHeader(ctx.req.header("x-ezcdn-metadata"));
	if (customMetadata === null) {
		return ctx.json(
			{ success: false, error: "X-Ezcdn-Metadata header must be a valid JSON object" },
			400,
		);
	}
	customMetadata[VISIBILITY_META_KEY] = visibility;

	const cacheControl = ctx.req.query("cacheControl") ?? ctx.req.header("cache-control");
	const contentDisposition = ctx.req.header("content-disposition");
	const contentEncoding = ctx.req.header("content-encoding");
	const contentLanguage = ctx.req.header("content-language");

	const httpMetadata: R2HTTPMetadata = {
		contentType: inferContentType(keyCheck.key, ctx.req.header("content-type")),
		...(cacheControl ? { cacheControl } : {}),
		...(contentDisposition ? { contentDisposition } : {}),
		...(contentEncoding ? { contentEncoding } : {}),
		...(contentLanguage ? { contentLanguage } : {}),
	};

	const previous = await getBucket(ctx.env).head(keyCheck.key);
	const parsedContentLength =
		contentLengthHeader !== undefined && /^\d+$/.test(contentLengthHeader.trim())
			? Number(contentLengthHeader.trim())
			: null;

	let putResult: R2Object | null;
	if (
		parsedContentLength !== null &&
		Number.isSafeInteger(parsedContentLength) &&
		parsedContentLength >= 0 &&
		ctx.req.raw.body &&
		typeof FixedLengthStream === "function"
	) {
		// Stream directly to R2 without buffering full payload in Worker memory.
		// Await both promises concurrently with Promise.all so neither can leak an unhandled rejection.
		const fixed = new FixedLengthStream(parsedContentLength);
		try {
			const [res] = await Promise.all([
				getBucket(ctx.env).put(keyCheck.key, fixed.readable, {
					httpMetadata,
					customMetadata,
				}),
				ctx.req.raw.body.pipeTo(fixed.writable),
			]);
			putResult = res;
		} catch {
			return ctx.json(
				{ success: false, error: "Upload stream failed or Content-Length mismatch" },
				400,
			);
		}
	} else {
		const staged = await uploadUnknownLengthStream(
			getBucket(ctx.env),
			keyCheck.key,
			ctx.req.raw.body,
			config.maxUploadSize,
			{ httpMetadata, customMetadata },
		);
		if (staged.status === "too_large") {
			return ctx.json(
				{
					success: false,
					error: `Payload exceeds maximum upload size of ${config.maxUploadSize} bytes`,
				},
				413,
			);
		}
		if (staged.status === "error") {
			return ctx.json({ success: false, error: "Failed to store object in R2" }, 500);
		}
		putResult = staged.object;
	}

	if (!putResult) {
		return ctx.json({ success: false, error: "Failed to store object in R2" }, 500);
	}

	await purgeEdgeCache(baseUrl, keyCheck.key, previous?.version);

	return ctx.json(
		{
			success: true,
			data: serializeR2Object(putResult, baseUrl, config.defaultVisibility, config.objectUrlPrefix),
		},
		201,
	);
});

// Delete a single object by key
objects.delete("/*", async (ctx) => {
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	const rawKey = extractPathRemainder(ctx.req.url, "/objects/");
	const keyCheck = decodeAndValidateObjectKey(rawKey);
	if (!keyCheck.ok) {
		return ctx.json({ success: false, error: keyCheck.error }, 400);
	}

	const existing = await getBucket(ctx.env).head(keyCheck.key);
	if (!existing) {
		return ctx.json({ success: false, error: "Object not found" }, 404);
	}

	await getBucket(ctx.env).delete(keyCheck.key);
	await purgeEdgeCache(baseUrl, keyCheck.key, existing.version);

	return ctx.json({
		success: true,
		data: { deleted: true, key: keyCheck.key },
	});
});

// Bucket summary stats
const stats = new Hono<HonoContext>();

stats.get("/", async (ctx) => {
	const config = getConfig(ctx.env);
	const maxScan = 5000;

	let cursor: string | undefined;
	let totalObjects = 0;
	let totalBytes = 0;
	let publicCount = 0;
	let privateCount = 0;
	let truncated = false;
	const byCategory: Record<string, { count: number; bytes: number }> = {};

	do {
		const listed = await getBucket(ctx.env).list({
			cursor,
			limit: 1000,
			include: ["httpMetadata", "customMetadata"],
		});

		for (const obj of listed.objects) {
			if (isFolderMarkerObject(obj)) continue;

			totalObjects++;
			totalBytes += obj.size;
			const vis = getObjectVisibility(obj, config.defaultVisibility);
			if (vis === "public") publicCount++;
			else privateCount++;

			const ct = inferContentType(obj.key, obj.httpMetadata?.contentType);
			const category = categorizeMime(ct);
			if (!byCategory[category]) {
				byCategory[category] = { count: 0, bytes: 0 };
			}
			byCategory[category].count++;
			byCategory[category].bytes += obj.size;
		}

		if (listed.truncated && totalObjects >= maxScan) {
			truncated = true;
			break;
		}
		cursor = listed.truncated ? listed.cursor : undefined;
	} while (cursor);

	return ctx.json({
		success: true,
		data: {
			bucketLabel: config.bucketLabel,
			defaultVisibility: config.defaultVisibility,
			totalObjects,
			totalBytes,
			publicCount,
			privateCount,
			truncated,
			byCategory,
		},
	});
});

export { objects, stats };
