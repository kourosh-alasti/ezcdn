import { defineTools, ToolError } from "@every-app/sdk/server";
import { z } from "zod";
import type { Bindings } from "./ctx";
import { getBucket, getConfig, resolveBaseUrl } from "./ctx";
import { createSignedToken } from "./lib/crypto";
import { buildObjectUrlPath, validateObjectKey, validatePrefix } from "./lib/keys";
import { inferContentType } from "./lib/mime";
import {
	copyR2Object,
	getObjectVisibility,
	isFolderMarkerObject,
	purgeEdgeCache,
	serializeR2Object,
	VISIBILITY_META_KEY,
} from "./lib/r2";

const MAX_TOOL_TEXT_BYTES = 256 * 1024; // 256 KiB
const textEncoder = new TextEncoder();

function asBindings(raw: unknown): Bindings {
	return raw as Bindings;
}

function requireValidKey(literalKey: string, rejectFolderMarkerBasename = false): string {
	const check = validateObjectKey(literalKey, { rejectFolderMarkerBasename });
	if (!check.ok) {
		throw new ToolError(check.error);
	}
	return check.key;
}

export const tools = defineTools(
	{
		list_objects: {
			title: "List objects",
			description:
				"List objects and virtual folders stored in the R2 bucket. Filter by prefix, visibility, or search text.",
			risk: "read",
			input: z
				.object({
					prefix: z.string().optional().describe("Literal folder prefix, e.g. 'images/'"),
					delimiter: z
						.string()
						.optional()
						.describe("Folder delimiter (defaults to '/'). Pass '' for a flat recursive listing."),
					visibility: z
						.enum(["all", "public", "private"])
						.optional()
						.describe("Filter by visibility"),
					search: z.string().optional().describe("Case-insensitive substring match on object keys"),
					limit: z.number().int().min(1).max(200).optional().describe("Max objects to return"),
					cursor: z.string().optional().describe("Pagination cursor from a previous call"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);

				const prefixCheck = validatePrefix(input.prefix);
				if (!prefixCheck.ok) {
					throw new ToolError(prefixCheck.error);
				}

				const delimiter = input.delimiter === undefined ? "/" : input.delimiter;
				const listed = await getBucket(env).list({
					prefix: prefixCheck.key || undefined,
					delimiter: delimiter || undefined,
					cursor: input.cursor || undefined,
					limit: input.limit ?? 100,
					include: ["httpMetadata", "customMetadata"],
				});

				const search = input.search?.trim().toLowerCase() ?? "";
				const visibilityFilter = input.visibility ?? "all";

				let folders = (listed.delimitedPrefixes ?? []).map((p) => {
					const trimmed = p.replace(/\/+$/, "");
					return { prefix: p, name: trimmed.slice(trimmed.lastIndexOf("/") + 1) };
				});

				let objects = listed.objects
					.filter((obj) => !isFolderMarkerObject(obj))
					.map((obj) =>
						serializeR2Object(obj, baseUrl, config.defaultVisibility, config.objectUrlPrefix),
					);

				if (visibilityFilter !== "all") {
					objects = objects.filter((o) => o.visibility === visibilityFilter);
				}
				if (search) {
					objects = objects.filter((o) => o.key.toLowerCase().includes(search));
					folders = folders.filter((f) => f.prefix.toLowerCase().includes(search));
				}

				return {
					prefix: prefixCheck.key,
					folders,
					objects,
					truncated: listed.truncated,
					cursor: listed.truncated ? listed.cursor : null,
				};
			},
		},

		get_object_metadata: {
			title: "Get object metadata",
			description:
				"Inspect metadata, size, ETag, visibility, and direct URL for a single object without downloading its body.",
			risk: "read",
			input: z
				.object({
					key: z.string().min(1).describe("Literal object key, e.g. 'images/logo.png'"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const key = requireValidKey(input.key);

				const head = await getBucket(env).head(key);
				if (!head || isFolderMarkerObject(head)) {
					throw new ToolError(`Object '${key}' not found`);
				}
				return serializeR2Object(head, baseUrl, config.defaultVisibility, config.objectUrlPrefix);
			},
		},

		get_bucket_stats: {
			title: "Get bucket stats",
			description:
				"Return total object count, total bytes stored, and public vs private breakdown.",
			risk: "read",
			input: z.object({}).strict(),
			handler: async (_input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);

				let cursor: string | undefined;
				let totalObjects = 0;
				let totalBytes = 0;
				let publicCount = 0;
				let privateCount = 0;
				let truncated = false;

				do {
					const listed = await getBucket(env).list({
						cursor,
						limit: 1000,
						include: ["customMetadata"],
					});
					for (const obj of listed.objects) {
						if (isFolderMarkerObject(obj)) continue;
						totalObjects++;
						totalBytes += obj.size;
						if (getObjectVisibility(obj, config.defaultVisibility) === "public") {
							publicCount++;
						} else {
							privateCount++;
						}
					}
					if (listed.truncated && totalObjects >= 5000) {
						truncated = true;
						break;
					}
					cursor = listed.truncated ? listed.cursor : undefined;
				} while (cursor);

				return {
					bucketLabel: config.bucketLabel,
					defaultVisibility: config.defaultVisibility,
					totalObjects,
					totalBytes,
					publicCount,
					privateCount,
					truncated,
				};
			},
		},

		read_text_object: {
			title: "Read text object",
			description:
				"Read UTF-8 text content from an object (up to 256 KiB), such as JSON, Markdown, SVG, HTML, CSS, or config files.",
			risk: "read",
			input: z
				.object({
					key: z.string().min(1).describe("Literal object key to read"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const key = requireValidKey(input.key);

				const head = await getBucket(env).head(key);
				if (!head || isFolderMarkerObject(head)) {
					throw new ToolError(`Object '${key}' not found`);
				}
				if (head.size > MAX_TOOL_TEXT_BYTES) {
					throw new ToolError(
						`Object '${key}' is ${head.size} bytes, exceeding the ${MAX_TOOL_TEXT_BYTES}-byte text read limit. Generate a signed URL instead.`,
					);
				}

				const obj = await getBucket(env).get(key);
				if (!obj) {
					throw new ToolError(`Object '${key}' not found`);
				}
				return {
					key,
					size: obj.size,
					contentType: inferContentType(key, obj.httpMetadata?.contentType),
					content: await obj.text(),
				};
			},
		},

		put_text_object: {
			title: "Upload text object",
			description:
				"Create or overwrite a UTF-8 text object (JSON, Markdown, SVG, HTML, CSS, plain text) in R2 with public or private visibility.",
			risk: "write",
			destructive: true,
			input: z
				.object({
					key: z
						.string()
						.min(1)
						.describe("Literal destination object key, e.g. 'data/config.json'"),
					content: z.string().describe("UTF-8 text contents"),
					visibility: z
						.enum(["public", "private"])
						.optional()
						.describe("Object visibility (defaults to bucket default)"),
					contentType: z.string().optional().describe("Optional explicit Content-Type"),
					cacheControl: z.string().optional().describe("Optional Cache-Control header"),
					customMetadata: z
						.record(z.string().min(1).max(128), z.string().max(2048))
						.optional()
						.describe("Optional string key-value custom metadata"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const key = requireValidKey(input.key, true);

				const body = textEncoder.encode(input.content);
				if (body.byteLength > config.maxUploadSize) {
					throw new ToolError(
						`Payload exceeds maximum upload size of ${config.maxUploadSize} bytes`,
					);
				}

				const visibility = input.visibility ?? config.defaultVisibility;
				const customMetadata: Record<string, string> = {
					...(input.customMetadata ?? {}),
					[VISIBILITY_META_KEY]: visibility,
				};

				const httpMetadata: R2HTTPMetadata = {
					contentType: inferContentType(key, input.contentType),
					...(input.cacheControl ? { cacheControl: input.cacheControl } : {}),
				};

				const bucket = getBucket(env);
				const previous = await bucket.head(key);
				const putResult = await bucket.put(key, body, {
					httpMetadata,
					customMetadata,
				});
				if (!putResult) {
					throw new ToolError("Failed to store object in R2");
				}

				await purgeEdgeCache(baseUrl, key, previous?.version);
				return serializeR2Object(
					putResult,
					baseUrl,
					config.defaultVisibility,
					config.objectUrlPrefix,
				);
			},
		},

		update_object_metadata: {
			title: "Update object metadata",
			description:
				"Change an object's visibility (public or private), HTTP headers (Content-Type, Cache-Control, Content-Disposition), or custom metadata.",
			risk: "write",
			idempotent: true,
			input: z
				.object({
					key: z.string().min(1).describe("Literal object key to update"),
					visibility: z.enum(["public", "private"]).optional(),
					contentType: z.string().optional(),
					cacheControl: z.string().optional(),
					contentDisposition: z.string().optional(),
					customMetadata: z.record(z.string().min(1).max(128), z.string().max(2048)).optional(),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const key = requireValidKey(input.key);

				const bucket = getBucket(env);
				const existing = await bucket.head(key);
				if (!existing || isFolderMarkerObject(existing)) {
					throw new ToolError(`Object '${key}' not found`);
				}

				const nextVisibility =
					input.visibility ?? getObjectVisibility(existing, config.defaultVisibility);
				const nextCustomMetadata: Record<string, string> = input.customMetadata
					? { ...input.customMetadata }
					: { ...(existing.customMetadata ?? {}) };
				nextCustomMetadata[VISIBILITY_META_KEY] = nextVisibility;

				const nextHttpMetadata: R2HTTPMetadata = {
					...(existing.httpMetadata ?? {}),
					...(input.contentType !== undefined
						? { contentType: input.contentType.trim() || undefined }
						: {}),
					...(input.cacheControl !== undefined
						? { cacheControl: input.cacheControl.trim() || undefined }
						: {}),
					...(input.contentDisposition !== undefined
						? { contentDisposition: input.contentDisposition.trim() || undefined }
						: {}),
				};

				const updated = await copyR2Object(bucket, key, key, {
					httpMetadata: nextHttpMetadata,
					customMetadata: nextCustomMetadata,
					replaceHttpMetadata: true,
					replaceCustomMetadata: true,
					onlyIfEtagMatches: existing.etag,
				});
				if (updated.status === "not_found") {
					throw new ToolError(`Object '${key}' not found`);
				}
				if (updated.status === "conflict") {
					throw new ToolError(
						`Object '${key}' was modified concurrently during metadata update; please retry.`,
					);
				}

				await purgeEdgeCache(baseUrl, key, existing.version);
				return serializeR2Object(
					updated.object,
					baseUrl,
					config.defaultVisibility,
					config.objectUrlPrefix,
				);
			},
		},

		create_signed_url: {
			title: "Create signed share URL",
			description:
				"Generate a time-limited HMAC-SHA256 signed URL that grants temporary unauthenticated read access to a private (or public) object.",
			risk: "write",
			input: z
				.object({
					key: z.string().min(1).describe("Literal object key to sign"),
					expiresIn: z
						.number()
						.int()
						.min(10)
						.max(2592000)
						.optional()
						.describe("Expiration in seconds (default 3600 = 1 hour, max 30 days)"),
					download: z.boolean().optional().describe("Force browser download disposition"),
					filename: z.string().max(255).optional().describe("Optional download filename override"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const key = requireValidKey(input.key);

				const head = await getBucket(env).head(key);
				if (!head || isFolderMarkerObject(head)) {
					throw new ToolError(`Object '${key}' not found`);
				}

				const expiresIn = input.expiresIn ?? 3600;
				const expires = Math.floor(Date.now() / 1000) + expiresIn;
				const sig = await createSignedToken(env, {
					key,
					expires,
					download: input.download ?? false,
					filename: input.filename,
				});
				if (!sig) {
					throw new ToolError("Signing secret is not configured");
				}

				const url = new URL(`${baseUrl}${buildObjectUrlPath(key, config.objectUrlPrefix)}`);
				url.searchParams.set("expires", String(expires));
				if (input.download) url.searchParams.set("download", "1");
				if (input.filename) url.searchParams.set("filename", input.filename);
				url.searchParams.set("sig", sig);

				return {
					key,
					url: url.toString(),
					expiresAt: new Date(expires * 1000).toISOString(),
					expiresIn,
				};
			},
		},

		copy_object: {
			title: "Copy or move object",
			description:
				"Copy an object to a new key, optionally deleting the source key (rename/move) or replacing an existing destination when overwrite is true.",
			risk: "write",
			destructive: true,
			input: z
				.object({
					sourceKey: z.string().min(1).describe("Existing literal source key"),
					destinationKey: z.string().min(1).describe("Literal destination key"),
					deleteSource: z
						.boolean()
						.optional()
						.describe("Set true to move/rename (deletes sourceKey after copy)"),
					overwrite: z
						.boolean()
						.optional()
						.describe("Set true to replace an existing object at destinationKey (default false)"),
					visibility: z.enum(["public", "private"]).optional(),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const config = getConfig(env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const sourceKey = requireValidKey(input.sourceKey);
				const destinationKey = requireValidKey(input.destinationKey, true);

				const bucket = getBucket(env);
				const prevSrc = await bucket.head(sourceKey);
				const prevDst = await bucket.head(destinationKey);

				const result = await copyR2Object(bucket, sourceKey, destinationKey, {
					...(input.visibility
						? { customMetadata: { [VISIBILITY_META_KEY]: input.visibility } }
						: {}),
					onlyIfNotExists: !input.overwrite,
				});

				if (result.status === "not_found") {
					throw new ToolError(`Source object '${sourceKey}' not found`);
				}
				if (result.status === "conflict") {
					throw new ToolError(
						`Destination '${destinationKey}' already exists. Pass overwrite: true to replace it.`,
					);
				}

				if (input.deleteSource && sourceKey !== destinationKey) {
					await bucket.delete(sourceKey);
					await purgeEdgeCache(baseUrl, sourceKey, prevSrc?.version);
				}
				await purgeEdgeCache(baseUrl, destinationKey, prevDst?.version);

				return serializeR2Object(
					result.object,
					baseUrl,
					config.defaultVisibility,
					config.objectUrlPrefix,
				);
			},
		},

		delete_object: {
			title: "Delete object",
			description: "Permanently delete a single object from the R2 bucket.",
			risk: "write",
			destructive: true,
			input: z
				.object({
					key: z.string().min(1).describe("Literal object key to permanently delete"),
				})
				.strict(),
			handler: async (input, context) => {
				const env = asBindings(context.env);
				const baseUrl = resolveBaseUrl(context.request.url, env);
				const key = requireValidKey(input.key);

				const bucket = getBucket(env);
				const head = await bucket.head(key);
				if (!head || isFolderMarkerObject(head)) {
					throw new ToolError(`Object '${key}' not found`);
				}

				await bucket.delete(key);
				await purgeEdgeCache(baseUrl, key, head.version);
				return { deleted: true, key };
			},
		},
	},
	{
		instructions:
			"ezcdn manages public and private objects in Cloudflare R2. Call list_objects first when you don't know exact keys. Public objects are served directly without auth; for private objects, call create_signed_url to share temporary access.",
	},
);
