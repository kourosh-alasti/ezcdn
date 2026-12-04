import type { Bindings } from "../ctx";

const encoder = new TextEncoder();

export const SESSION_COOKIE_NAME = "ezcdn_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const CONSOLE_LOGIN_TTL_SECONDS = 5 * 60;

function toBase64Url(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i++) {
		binary += String.fromCharCode(bytes[i]);
	}
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array | null {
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

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a[i] ^ b[i];
	}
	return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
	const key = await importHmacKey(secret);
	const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
	return new Uint8Array(sig);
}

/**
 * Constant-time string comparison using SHA-256 digests so lengths are not leaked.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
	const [hashA, hashB] = await Promise.all([
		crypto.subtle.digest("SHA-256", encoder.encode(a)),
		crypto.subtle.digest("SHA-256", encoder.encode(b)),
	]);
	return timingSafeEqualBytes(new Uint8Array(hashA), new Uint8Array(hashB));
}

function getSigningSecret(env: Bindings): string | null {
	const explicit = env.SIGNING_SECRET?.trim();
	if (explicit) return explicit;
	const apiKey = env.API_KEY?.trim();
	if (apiKey) return `ezcdn:sign:${apiKey}`;
	return null;
}

function getSessionSecret(env: Bindings): string | null {
	const apiKey = env.API_KEY?.trim();
	if (!apiKey) return null;
	const salt = env.SIGNING_SECRET?.trim() ?? "";
	return `ezcdn:session:${apiKey}:${salt}`;
}

export type SignedUrlParams = {
	key: string;
	expires: number;
	download?: boolean;
	filename?: string;
};

function buildSignedPayload(params: SignedUrlParams): string {
	const downloadFlag = params.download ? "1" : "0";
	const filename = params.filename ?? "";
	return `v1\n${params.key}\n${params.expires}\n${downloadFlag}\n${filename}`;
}

export async function createSignedToken(
	env: Bindings,
	params: SignedUrlParams,
): Promise<string | null> {
	const secret = getSigningSecret(env);
	if (!secret) return null;
	const mac = await hmacSha256(secret, buildSignedPayload(params));
	return toBase64Url(mac);
}

export type SignedUrlVerification =
	| { valid: true }
	| { valid: false; reason: "missing" | "expired" | "invalid" | "unconfigured" };

export async function verifySignedRequest(
	env: Bindings,
	key: string,
	url: URL,
	nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SignedUrlVerification> {
	const sig = url.searchParams.get("sig");
	const expiresParam = url.searchParams.get("expires");

	if (!sig || !expiresParam) {
		return { valid: false, reason: "missing" };
	}

	const expires = Number(expiresParam);
	if (!Number.isInteger(expires) || expires <= 0) {
		return { valid: false, reason: "invalid" };
	}

	if (nowSeconds > expires) {
		return { valid: false, reason: "expired" };
	}

	const secret = getSigningSecret(env);
	if (!secret) {
		return { valid: false, reason: "unconfigured" };
	}

	const download = url.searchParams.get("download") === "1";
	const filename = url.searchParams.get("filename") ?? undefined;

	const expected = await hmacSha256(
		secret,
		buildSignedPayload({ key, expires, download, filename }),
	);
	const provided = fromBase64Url(sig);
	if (!provided) {
		return { valid: false, reason: "invalid" };
	}

	return timingSafeEqualBytes(expected, provided)
		? { valid: true }
		: { valid: false, reason: "invalid" };
}

async function createExpiringToken(secret: string, ttlSeconds: number): Promise<string> {
	const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
	const nonceBytes = new Uint8Array(12);
	crypto.getRandomValues(nonceBytes);
	const payload = `${exp}.${toBase64Url(nonceBytes)}`;
	const sig = await hmacSha256(secret, payload);
	return `${payload}.${toBase64Url(sig)}`;
}

async function verifyExpiringToken(
	secret: string,
	token: string,
	nowSeconds: number,
): Promise<boolean> {
	const parts = token.split(".");
	if (parts.length !== 3) return false;

	const [expStr, nonce, sigStr] = parts;
	const exp = Number(expStr);
	if (!Number.isInteger(exp) || exp <= nowSeconds || !nonce || !sigStr) {
		return false;
	}

	const expected = await hmacSha256(secret, `${expStr}.${nonce}`);
	const provided = fromBase64Url(sigStr);
	if (!provided) return false;

	return timingSafeEqualBytes(expected, provided);
}

export async function createSessionToken(
	env: Bindings,
	ttlSeconds = SESSION_TTL_SECONDS,
): Promise<string | null> {
	const secret = getSessionSecret(env);
	return secret ? createExpiringToken(secret, ttlSeconds) : null;
}

export async function verifySessionToken(
	env: Bindings,
	token: string | undefined,
	nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
	const secret = getSessionSecret(env);
	return secret && token ? verifyExpiringToken(secret, token, nowSeconds) : false;
}

export function createConsoleLoginToken(secret: string, origin: string): Promise<string> {
	return createExpiringToken(`ezcdn:console-login:${origin}:${secret}`, CONSOLE_LOGIN_TTL_SECONDS);
}

export function verifyConsoleLoginToken(
	secret: string,
	origin: string,
	token: string,
	nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
	return verifyExpiringToken(`ezcdn:console-login:${origin}:${secret}`, token, nowSeconds);
}
