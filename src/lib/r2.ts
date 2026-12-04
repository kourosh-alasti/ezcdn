import type { Visibility } from "../ctx";
import { parseVisibility } from "../ctx";
import { encodeKeyPath } from "./keys";
import { inferContentType } from "./mime";

export const VISIBILITY_META_KEY = "visibility";
export const FOLDER_MARKER_KEY = ".ezcdn_folder";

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
	const url = `${baseUrl}${objectUrlPrefix}/${encodeKeyPath(object.key)}`;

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
 * Removes any Cloudflare edge cache entry for the given object key.
 * Purges both root (`/<key>`) and EveryApp (`/o/<key>`) paths.
 */
export async function purgeEdgeCache(baseUrl: string, key: string): Promise<void> {
	try {
		const cacheStorage = caches as unknown as { default?: Cache };
		const cache = cacheStorage?.default;
		if (!cache) return;
		const encoded = encodeKeyPath(key);
		const urls = [
			`${baseUrl}/${encoded}`,
			`${baseUrl}/${encoded}?download=1`,
			`${baseUrl}/o/${encoded}`,
			`${baseUrl}/o/${encoded}?download=1`,
		];
		await Promise.all(urls.map((u) => cache.delete(new Request(u, { method: "GET" }))));
	} catch {
		// Edge cache purge is best-effort
	}
}

export async function copyR2Object(
	bucket: R2Bucket,
	sourceKey: string,
	destinationKey: string,
	overrides?: {
		httpMetadata?: R2HTTPMetadata;
		customMetadata?: Record<string, string>;
		replaceHttpMetadata?: boolean;
		replaceCustomMetadata?: boolean;
	},
): Promise<R2Object | null> {
	const source = await bucket.get(sourceKey);
	if (!source) return null;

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

	const putResult = await bucket.put(destinationKey, source.body, {
		httpMetadata,
		customMetadata,
	});
	return putResult;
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
