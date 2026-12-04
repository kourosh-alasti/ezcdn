const RESERVED_ROOT_SEGMENTS = new Set([
	"api",
	"_console",
	"health",
	"o",
	"_b64",
	"everyapp-icon.svg",
]);
export const FOLDER_MARKER_BASENAME = ".ezcdn_folder";
const MAX_KEY_BYTES = 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });

export type KeyValidationResult = { ok: true; key: string } | { ok: false; error: string };

export type KeyValidationOptions = {
	allowTrailingSlash?: boolean;
	/** Reject `.ezcdn_folder` as the final object basename (used on write destinations). */
	rejectFolderMarkerBasename?: boolean;
};

/**
 * Validates and normalizes a LITERAL R2 object key (no URL decoding).
 * Use this for JSON fields, multipart form fields, already-decoded query params, and MCP tool inputs.
 */
export function validateObjectKey(
	literalKey: string,
	options?: KeyValidationOptions,
): KeyValidationResult {
	let key = literalKey.replace(/^\/+/, "");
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

	if (
		options?.rejectFolderMarkerBasename &&
		segments[segments.length - 1] === FOLDER_MARKER_BASENAME
	) {
		return {
			ok: false,
			error: `Object basename '${FOLDER_MARKER_BASENAME}' is reserved for internal folder markers`,
		};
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
 * Decodes a raw URL path remainder ONCE (per segment so encoded slashes cannot smuggle
 * separators) and validates the resulting literal object key.
 * Use this ONLY for raw URL pathnames (`new URL(req.url).pathname`).
 */
export function decodeAndValidateObjectKey(
	rawUrlPath: string,
	options?: KeyValidationOptions,
): KeyValidationResult {
	const stripped = rawUrlPath.replace(/^\/+/, "");
	const withoutTrailing = options?.allowTrailingSlash ? stripped : stripped.replace(/\/+$/, "");
	if (!withoutTrailing) {
		return { ok: false, error: "Object key is required" };
	}

	const rawSegments = withoutTrailing.split("/");
	const decodedSegments: string[] = [];
	for (let i = 0; i < rawSegments.length; i++) {
		const rawSeg = rawSegments[i];
		if (options?.allowTrailingSlash && i === rawSegments.length - 1 && rawSeg === "") {
			decodedSegments.push("");
			continue;
		}
		let decoded: string;
		try {
			decoded = decodeURIComponent(rawSeg);
		} catch {
			return { ok: false, error: "Invalid URL encoding in object key" };
		}
		if (decoded.includes("/")) {
			return { ok: false, error: "Encoded path separators are not allowed in object key segments" };
		}
		decodedSegments.push(decoded);
	}

	return validateObjectKey(decodedSegments.join("/"), options);
}

/**
 * Validates a literal prefix (no URL decoding) used for folder listing or folder deletion.
 * Empty prefix returns "".
 */
export function validatePrefix(rawPrefix: string | undefined | null): KeyValidationResult {
	if (!rawPrefix) {
		return { ok: true, key: "" };
	}
	const trimmed = rawPrefix.replace(/^\/+/, "");
	if (!trimmed) {
		return { ok: true, key: "" };
	}
	return validateObjectKey(trimmed, { allowTrailingSlash: true });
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

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
	try {
		const padded = input.replace(/-/g, "+").replace(/_/g, "/");
		const padLength = (4 - (padded.length % 4)) % 4;
		const binary = atob(padded + "=".repeat(padLength));
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i++) {
			bytes[i] = binary.charCodeAt(i);
		}
		return bytes;
	} catch {
		return null;
	}
}

/**
 * Encodes a literal key into a URL path under `objectUrlPrefix`.
 * When `objectUrlPrefix === "/o"` (EveryApp public route) and the key contains a literal `%`,
 * uses `/o/_b64/<base64url>` so the EveryApp Gateway never sees an ambiguous `%` after decoding.
 */
export function buildObjectUrlPath(key: string, objectUrlPrefix = ""): string {
	if (objectUrlPrefix === "/o" && key.includes("%")) {
		return `/o/_b64/${bytesToBase64Url(encoder.encode(key))}`;
	}
	return `${objectUrlPrefix}/${encodeKeyPath(key)}`;
}

/**
 * Decodes a `/_b64/<token>` encoded key path back to a validated literal key.
 */
export function decodeBase64UrlKey(encodedToken: string): KeyValidationResult {
	const bytes = base64UrlToBytes(encodedToken);
	if (!bytes) {
		return { ok: false, error: "Invalid base64url object key" };
	}
	let literal: string;
	try {
		literal = decoder.decode(bytes);
	} catch {
		return { ok: false, error: "Invalid UTF-8 in base64url object key" };
	}
	return validateObjectKey(literal);
}

/**
 * Extracts the filename portion of an object key.
 */
export function getKeyBasename(key: string): string {
	const cleaned = key.replace(/\/+$/, "");
	const idx = cleaned.lastIndexOf("/");
	return idx === -1 ? cleaned : cleaned.slice(idx + 1);
}
