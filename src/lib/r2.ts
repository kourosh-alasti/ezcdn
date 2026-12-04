import type { Visibility } from "../ctx";
import { parseVisibility } from "../ctx";
import { buildObjectUrlPath, encodeKeyPath, FOLDER_MARKER_BASENAME } from "./keys";
import { inferContentType } from "./mime";

export const VISIBILITY_META_KEY = "visibility";
export const FOLDER_MARKER_KEY = FOLDER_MARKER_BASENAME;

export type SerializedObject = {
	key: string;
	size: number;
	etag: string;
	httpEtag: string;
	uploaded: string;
	visibility: Visibility;
	contentType: string;
	httpMetadata: R2HTTPMetadata;
	customMetadata: Record<string, string>;
	url: string;
};

export function isFolderMarkerObject(object: Pick<R2Object, "key" | "customMetadata">): boolean {
	const isMarkerPath =
		object.key === FOLDER_MARKER_KEY || object.key.endsWith(`/${FOLDER_MARKER_KEY}`);
	return isMarkerPath && object.customMetadata?.folderMarker === "true";
}

export function getObjectVisibility(
	object: Pick<R2Object, "customMetadata">,
	defaultVisibility: Visibility,
): Visibility {
	return parseVisibility(object.customMetadata?.[VISIBILITY_META_KEY]) ?? defaultVisibility;
}

export function serializeR2Object(
	object: R2Object,
	baseUrl: string,
	defaultVisibility: Visibility,
	objectUrlPrefix = "",
): SerializedObject {
	const visibility = getObjectVisibility(object, defaultVisibility);
	const customMetadata: Record<string, string> = { ...(object.customMetadata ?? {}) };
	const contentType = inferContentType(object.key, object.httpMetadata?.contentType);
	const url = `${baseUrl}${buildObjectUrlPath(object.key, objectUrlPrefix)}`;

	return {
		key: object.key,
		size: object.size,
		etag: object.etag,
		httpEtag: object.httpEtag,
		uploaded: object.uploaded.toISOString(),
		visibility,
		contentType,
		httpMetadata: object.httpMetadata ?? {},
		customMetadata,
		url,
	};
}

/**
 * Best-effort local PoP edge cache purge for an object's URLs.
 * Note: served responses also key `caches.default` by unique R2 object `version` after verifying
 * live `head()` visibility, so revocation, overwrites, and metadata changes take effect immediately.
 */
export async function purgeEdgeCache(
	baseUrl: string,
	key: string,
	version?: string,
): Promise<void> {
	try {
		const cacheStorage = caches as unknown as { default?: Cache };
		const cache = cacheStorage?.default;
		if (!cache) return;
		const rootPath = `/${encodeKeyPath(key)}`;
		const prefixedPath = buildObjectUrlPath(key, "/o");
		const v = version ? `?v=${encodeURIComponent(version)}` : "";
		const vDl = version ? `?download=1&v=${encodeURIComponent(version)}` : "?download=1";
		const urls = [
			`${baseUrl}${rootPath}${v}`,
			`${baseUrl}${rootPath}${vDl}`,
			`${baseUrl}${prefixedPath}${v}`,
			`${baseUrl}${prefixedPath}${vDl}`,
		];
		await Promise.all(urls.map((u) => cache.delete(new Request(u, { method: "GET" }))));
	} catch {
		// Edge cache purge is best-effort
	}
}

export type CopyObjectResult =
	| { status: "ok"; object: R2Object }
	| { status: "not_found" }
	| { status: "conflict" };

export async function copyR2Object(
	bucket: R2Bucket,
	sourceKey: string,
	destinationKey: string,
	overrides?: {
		httpMetadata?: R2HTTPMetadata;
		customMetadata?: Record<string, string>;
		replaceHttpMetadata?: boolean;
		replaceCustomMetadata?: boolean;
		onlyIfNotExists?: boolean;
		onlyIfEtagMatches?: string;
	},
): Promise<CopyObjectResult> {
	const source = overrides?.onlyIfEtagMatches
		? await bucket.get(sourceKey, { onlyIf: { etagMatches: overrides.onlyIfEtagMatches } })
		: await bucket.get(sourceKey);
	if (!source) return { status: "not_found" };
	if (!("body" in source) || !source.body) {
		return { status: "conflict" };
	}
	const sourceBody = (source as R2ObjectBody).body;

	if (overrides?.onlyIfNotExists && sourceKey !== destinationKey) {
		const existingDest = await bucket.head(destinationKey);
		if (existingDest) {
			await sourceBody.cancel().catch(() => {});
			return { status: "conflict" };
		}
	}

	const httpMetadata: R2HTTPMetadata = overrides?.replaceHttpMetadata
		? { ...(overrides.httpMetadata ?? {}) }
		: {
				...(source.httpMetadata ?? {}),
				...(overrides?.httpMetadata ?? {}),
			};

	const customMetadata: Record<string, string> = overrides?.replaceCustomMetadata
		? { ...(overrides.customMetadata ?? {}) }
		: {
				...(source.customMetadata ?? {}),
				...(overrides?.customMetadata ?? {}),
			};

	const onlyIf: R2Conditional | undefined = overrides?.onlyIfEtagMatches
		? { etagMatches: overrides.onlyIfEtagMatches }
		: overrides?.onlyIfNotExists
			? { etagDoesNotMatch: "*" }
			: undefined;

	const putResult = await bucket.put(destinationKey, sourceBody, {
		httpMetadata,
		customMetadata,
		...(onlyIf ? { onlyIf } : {}),
	});

	if (!putResult) {
		return { status: "conflict" };
	}

	return { status: "ok", object: putResult };
}

export async function deleteByPrefix(bucket: R2Bucket, prefix: string): Promise<string[]> {
	const deleted: string[] = [];
	let cursor: string | undefined;

	do {
		const listed = await bucket.list({ prefix, cursor, limit: 1000 });
		const keys = listed.objects.map((o) => o.key);
		if (keys.length > 0) {
			await bucket.delete(keys);
			deleted.push(...keys);
		}
		cursor = listed.truncated ? listed.cursor : undefined;
	} while (cursor);

	return deleted;
}
