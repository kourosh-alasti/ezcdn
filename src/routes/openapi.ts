import { Hono } from "hono";
import type { HonoContext } from "../ctx";
import { resolveBaseUrl } from "../ctx";

function buildOpenApiSpec(serverUrl: string) {
	return {
		openapi: "3.1.0",
		info: {
			title: "ezcdn",
			version: "1.0.0",
			description:
				"Self-hosted distributed object store and CDN powered by Cloudflare Workers + R2. Serves public and private objects on your custom domain with signed URLs and a built-in management console at /_console.",
		},
		servers: [{ url: serverUrl, description: "Current Worker" }],
		components: {
			securitySchemes: {
				ApiKeyHeader: {
					type: "apiKey",
					in: "header",
					name: "X-API-Key",
				},
				BearerAuth: {
					type: "http",
					scheme: "bearer",
				},
			},
			schemas: {
				ObjectSummary: {
					type: "object",
					properties: {
						key: { type: "string", example: "images/hero.webp" },
						size: { type: "integer", example: 48120 },
						etag: { type: "string" },
						httpEtag: { type: "string" },
						uploaded: { type: "string", format: "date-time" },
						visibility: { type: "string", enum: ["public", "private"] },
						contentType: { type: "string", example: "image/webp" },
						httpMetadata: { type: "object", additionalProperties: true },
						customMetadata: {
							type: "object",
							additionalProperties: { type: "string" },
						},
						url: { type: "string", format: "uri" },
					},
				},
				ErrorResponse: {
					type: "object",
					properties: {
						success: { type: "boolean", example: false },
						error: { type: "string" },
					},
				},
			},
		},
		paths: {
			"/health": {
				get: {
					tags: ["System"],
					summary: "Health check",
					responses: {
						"200": { description: "Service status" },
					},
				},
			},
			"/o/{key}": {
				get: {
					tags: ["Serving"],
					summary: "Fetch an object via the /o/ prefix (EveryApp public route & standalone)",
					description:
						"Public objects are served directly with edge caching, ETag/304, and Range/206 support. Private objects require EveryApp Gateway sign-in, an API key, console session cookie, or a valid HMAC signed URL (?expires=...&sig=...).",
					parameters: [
						{ name: "key", in: "path", required: true, schema: { type: "string" } },
						{ name: "download", in: "query", schema: { type: "string", enum: ["1"] } },
						{ name: "filename", in: "query", schema: { type: "string" } },
						{ name: "expires", in: "query", schema: { type: "integer" } },
						{ name: "sig", in: "query", schema: { type: "string" } },
					],
					responses: {
						"200": { description: "Object body" },
						"206": { description: "Partial content (Range request)" },
						"304": { description: "Not modified" },
						"401": { description: "Standalone API credentials rejected" },
						"403": { description: "Invalid or expired signed URL in standalone mode" },
						"404": { description: "Object missing or private without access" },
					},
				},
			},
			"/{key}": {
				get: {
					tags: ["Serving"],
					summary: "Fetch an object directly from the CDN domain",
					description:
						"Public objects are served directly with edge caching, ETag/304, and Range/206 support. Private objects require an API key, console session cookie, or a valid HMAC signed URL (?expires=...&sig=...).",
					parameters: [
						{ name: "key", in: "path", required: true, schema: { type: "string" } },
						{ name: "download", in: "query", schema: { type: "string", enum: ["1"] } },
						{ name: "filename", in: "query", schema: { type: "string" } },
						{ name: "expires", in: "query", schema: { type: "integer" } },
						{ name: "sig", in: "query", schema: { type: "string" } },
					],
					responses: {
						"200": { description: "Object body" },
						"206": { description: "Partial content (Range request)" },
						"304": { description: "Not modified" },
						"401": { description: "Private object requires authentication" },
						"403": { description: "Invalid or expired signed URL" },
						"404": { description: "Object not found" },
					},
				},
				head: {
					tags: ["Serving"],
					summary: "Inspect headers for an object without transferring the body",
					parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
					responses: {
						"200": { description: "Headers returned" },
						"401": { description: "Private object requires authentication" },
						"404": { description: "Object not found" },
					},
				},
			},
			"/api/v1/auth/session": {
				get: {
					tags: ["Auth"],
					summary: "Check current authentication state and instance config",
					responses: { "200": { description: "Session status" } },
				},
			},
			"/api/v1/auth/login": {
				post: {
					tags: ["Auth"],
					summary: "Authenticate with API key and set an HttpOnly console session cookie",
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									required: ["apiKey"],
									properties: { apiKey: { type: "string" } },
								},
							},
						},
					},
					responses: {
						"200": { description: "Authenticated" },
						"401": { description: "Invalid API key" },
					},
				},
			},
			"/api/v1/auth/logout": {
				post: {
					tags: ["Auth"],
					summary: "Clear console session cookie",
					responses: { "200": { description: "Logged out" } },
				},
			},
			"/api/v1/stats": {
				get: {
					tags: ["Bucket"],
					summary: "Get bucket object counts, storage usage, and visibility breakdown",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					responses: { "200": { description: "Bucket statistics" } },
				},
			},
			"/api/v1/objects": {
				get: {
					tags: ["Objects"],
					summary: "List objects and virtual folders",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					parameters: [
						{ name: "prefix", in: "query", schema: { type: "string" } },
						{ name: "delimiter", in: "query", schema: { type: "string", default: "/" } },
						{ name: "cursor", in: "query", schema: { type: "string" } },
						{ name: "limit", in: "query", schema: { type: "integer", default: 100 } },
						{
							name: "visibility",
							in: "query",
							schema: { type: "string", enum: ["all", "public", "private"] },
						},
						{ name: "search", in: "query", schema: { type: "string" } },
					],
					responses: { "200": { description: "Object and folder listing" } },
				},
				post: {
					tags: ["Objects"],
					summary: "Upload an object via multipart/form-data",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					requestBody: {
						required: true,
						content: {
							"multipart/form-data": {
								schema: {
									type: "object",
									required: ["file"],
									properties: {
										file: { type: "string", format: "binary" },
										key: { type: "string" },
										prefix: { type: "string" },
										visibility: { type: "string", enum: ["public", "private"] },
										cacheControl: { type: "string" },
										contentType: { type: "string" },
										contentDisposition: { type: "string" },
										customMetadata: { type: "string", description: "JSON object string" },
									},
								},
							},
						},
					},
					responses: {
						"201": { description: "Object uploaded" },
						"413": { description: "Uploads disabled or payload exceeds MAX_UPLOAD_SIZE" },
					},
				},
			},
			"/api/v1/objects/{key}": {
				put: {
					tags: ["Objects"],
					summary: "Upload or overwrite an object with a raw request body",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					parameters: [
						{ name: "key", in: "path", required: true, schema: { type: "string" } },
						{
							name: "visibility",
							in: "query",
							schema: { type: "string", enum: ["public", "private"] },
						},
						{
							name: "X-Ezcdn-Visibility",
							in: "header",
							schema: { type: "string", enum: ["public", "private"] },
						},
						{
							name: "X-Ezcdn-Metadata",
							in: "header",
							schema: { type: "string", description: "JSON object string" },
						},
					],
					requestBody: {
						required: true,
						content: { "*/*": { schema: { type: "string", format: "binary" } } },
					},
					responses: {
						"201": { description: "Object stored" },
						"413": { description: "Uploads disabled or payload exceeds MAX_UPLOAD_SIZE" },
					},
				},
				delete: {
					tags: ["Objects"],
					summary: "Delete a single object",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
					responses: {
						"200": { description: "Object deleted" },
						"404": { description: "Object not found" },
					},
				},
			},
			"/api/v1/objects/meta/{key}": {
				get: {
					tags: ["Objects"],
					summary: "Inspect object metadata via R2.head() without body egress",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
					responses: {
						"200": { description: "Object metadata" },
						"404": { description: "Object not found" },
					},
				},
				patch: {
					tags: ["Objects"],
					summary: "Update object visibility, HTTP metadata, or custom metadata",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									properties: {
										visibility: { type: "string", enum: ["public", "private"] },
										httpMetadata: {
											type: "object",
											additionalProperties: false,
											properties: {
												contentType: { type: "string", maxLength: 255 },
												cacheControl: { type: "string", maxLength: 255 },
												contentDisposition: { type: "string", maxLength: 512 },
												contentEncoding: { type: "string", maxLength: 128 },
												contentLanguage: { type: "string", maxLength: 128 },
											},
										},
										customMetadata: { type: "object", additionalProperties: { type: "string" } },
									},
								},
							},
						},
					},
					responses: { "200": { description: "Updated object metadata" } },
				},
			},
			"/api/v1/objects/sign": {
				post: {
					tags: ["Objects"],
					summary: "Generate a time-limited HMAC-SHA256 signed URL",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									required: ["key"],
									properties: {
										key: { type: "string" },
										expiresIn: { type: "integer", default: 3600, minimum: 10, maximum: 2592000 },
										download: { type: "boolean", default: false },
										filename: { type: "string" },
									},
								},
							},
						},
					},
					responses: { "200": { description: "Signed URL generated" } },
				},
			},
			"/api/v1/objects/copy": {
				post: {
					tags: ["Objects"],
					summary: "Copy or move/rename an object",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									required: ["sourceKey", "destinationKey"],
									properties: {
										sourceKey: { type: "string" },
										destinationKey: { type: "string" },
										deleteSource: { type: "boolean", default: false },
										visibility: { type: "string", enum: ["public", "private"] },
									},
								},
							},
						},
					},
					responses: { "200": { description: "Object copied or moved" } },
				},
			},
			"/api/v1/objects/folders": {
				post: {
					tags: ["Objects"],
					summary: "Create a virtual folder prefix",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									required: ["prefix"],
									properties: { prefix: { type: "string" } },
								},
							},
						},
					},
					responses: { "201": { description: "Folder created" } },
				},
			},
			"/api/v1/objects/batch-delete": {
				post: {
					tags: ["Objects"],
					summary: "Delete multiple objects and/or recursive prefixes",
					security: [{ ApiKeyHeader: [] }, { BearerAuth: [] }],
					requestBody: {
						required: true,
						content: {
							"application/json": {
								schema: {
									type: "object",
									properties: {
										keys: { type: "array", items: { type: "string" } },
										prefixes: { type: "array", items: { type: "string" } },
									},
								},
							},
						},
					},
					responses: { "200": { description: "Deletion summary" } },
				},
			},
		},
	};
}

const openapi = new Hono<HonoContext>();

openapi.get("/", (ctx) => {
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);
	return ctx.json(buildOpenApiSpec(baseUrl));
});

export { openapi };
