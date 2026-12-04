const RESERVED_ROOT_SEGMENTS = new Set(["api", "_console", "health", "o", "everyapp-icon.svg"]);
const MAX_KEY_BYTES = 1024;
const encoder = new TextEncoder();

export type KeyValidationResult = { ok: true; key: string } | { ok: false; error: string };

/**
 * Validates and normalizes an R2 object key.
 * Prevents path traversal, control characters, empty segments, and collisions with reserved routes.
 */
export function normalizeObjectKey(
	rawKey: string,
	options?: { allowTrailingSlash?: boolean },
): KeyValidationResult {
	let decoded: string;
	try {
		decoded = decodeURIComponent(rawKey);
	} catch {
		return { ok: false, error: "Invalid URL encoding in object key" };
	}

	// Strip leading slashes
	let key = decoded.replace(/^\/+/, "");
	if (!options?.allowTrailingSlash) {
		key = key.replace(/\/+$/, "");
	}

	if (!key || key === "/") {
		return { ok: false, error: "Object key is required" };
	}

	if (encoder.encode(key).byteLength > MAX_KEY_BYTES) {
		return { ok: false, error: `Object key exceeds maximum length of ${MAX_KEY_BYTES} bytes` };
	}

	if (key.includes("\\") || key.includes("\0")) {
		return { ok: false, error: "Object key contains disallowed characters" };
	}

	// Disallow ASCII control characters (0x00 - 0x1F, 0x7F)
	for (let i = 0; i < key.length; i++) {
		const code = key.charCodeAt(i);
		if (code < 0x20 || code === 0x7f) {
			return { ok: false, error: "Object key contains control characters" };
		}
	}

	const trimmedForSegments = options?.allowTrailingSlash ? key.replace(/\/+$/, "") : key;
	const segments = trimmedForSegments.split("/");

	for (const seg of segments) {
		if (!seg || seg === "." || seg === "..") {
			return { ok: false, error: "Object key cannot contain empty, '.', or '..' path segments" };
		}
	}

	if (RESERVED_ROOT_SEGMENTS.has(segments[0].toLowerCase())) {
		return {
			ok: false,
			error: `Top-level prefix '${segments[0]}' is reserved by ezcdn`,
		};
	}

	return { ok: true, key };
}

/**
 * Normalizes a prefix used for folder listing or folder deletion.
 * Empty prefix returns "".
 */
export function normalizePrefix(rawPrefix: string | undefined | null): KeyValidationResult {
	if (!rawPrefix) {
		return { ok: true, key: "" };
	}
	const trimmed = rawPrefix.replace(/^\/+/, "");
	if (!trimmed) {
		return { ok: true, key: "" };
	}
	const validated = normalizeObjectKey(trimmed, { allowTrailingSlash: true });
	if (!validated.ok) return validated;
	return { ok: true, key: validated.key };
}

/**
 * URL-encodes each path segment of an object key while preserving '/' separators.
 */
export function encodeKeyPath(key: string): string {
	return key
		.split("/")
		.map((segment) => encodeURIComponent(segment))
		.join("/");
}

/**
 * Extracts the filename portion of an object key.
 */
export function getKeyBasename(key: string): string {
	const cleaned = key.replace(/\/+$/, "");
	const idx = cleaned.lastIndexOf("/");
	return idx === -1 ? cleaned : cleaned.slice(idx + 1);
}
