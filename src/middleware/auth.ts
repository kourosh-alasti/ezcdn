import { type EveryAppUser, getEveryAppUser } from "@every-app/sdk/server";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { HonoContext } from "../ctx";
import { getCloudflareAccessAudience, isEveryAppRuntime } from "../ctx";
import { SESSION_COOKIE_NAME, timingSafeEqual, verifySessionToken } from "../lib/crypto";

export type AuthCheckResult =
	| { authorized: true; method: "everyapp"; user: EveryAppUser }
	| { authorized: true; method: "api-key" | "session" | "cloudflare-access"; user: null }
	| { authorized: false; reason: "unconfigured" | "unauthorized" };

function extractApiKey(ctx: Context<HonoContext>): string | null {
	const xApiKey = ctx.req.header("x-api-key")?.trim();
	if (xApiKey) return xApiKey;

	const authHeader = ctx.req.header("authorization")?.trim();
	if (authHeader?.toLowerCase().startsWith("bearer ")) {
		const token = authHeader.slice(7).trim();
		if (token) return token;
	}

	return null;
}

export async function checkRequestAuth(ctx: Context<HonoContext>): Promise<AuthCheckResult> {
	// Inside EveryApp, the Gateway is the sole identity boundary.
	if (isEveryAppRuntime(ctx.env)) {
		try {
			const user = await getEveryAppUser(ctx.req.raw, ctx.env);
			if (user) {
				return { authorized: true, method: "everyapp", user };
			}
		} catch {
			// Unauthenticated or invalid identity token
		}
		return { authorized: false, reason: "unauthorized" };
	}

	const audience = getCloudflareAccessAudience(ctx.env);
	if (audience) {
		const execution = ctx.executionCtx as ExecutionContext & { access?: { aud: string } };
		return execution.access?.aud === audience
			? { authorized: true, method: "cloudflare-access", user: null }
			: { authorized: false, reason: "unauthorized" };
	}

	const configuredKey = ctx.env.API_KEY?.trim();
	if (!configuredKey) {
		return { authorized: false, reason: "unconfigured" };
	}

	const providedKey = extractApiKey(ctx);
	if (providedKey) {
		const matches = await timingSafeEqual(providedKey, configuredKey);
		if (matches) {
			return { authorized: true, method: "api-key", user: null };
		}
		return { authorized: false, reason: "unauthorized" };
	}

	const sessionCookie = getCookie(ctx, SESSION_COOKIE_NAME);
	if (sessionCookie) {
		const valid = await verifySessionToken(ctx.env, sessionCookie);
		if (valid) {
			return { authorized: true, method: "session", user: null };
		}
	}

	return { authorized: false, reason: "unauthorized" };
}

export const requireAuth = createMiddleware<HonoContext>(async (ctx, next) => {
	const result = await checkRequestAuth(ctx);

	if (!result.authorized) {
		if (result.reason === "unconfigured") {
			return ctx.json(
				{
					success: false,
					error:
						"Server misconfigured: API_KEY secret is not set. Run `wrangler secret put API_KEY` or configure `.dev.vars`.",
				},
				503,
			);
		}
		return ctx.json(
			{
				success: false,
				error: isEveryAppRuntime(ctx.env)
					? "Unauthorized: Sign in through the EveryApp Gateway."
					: getCloudflareAccessAudience(ctx.env)
						? "Unauthorized: Sign in through Cloudflare Access."
						: "Unauthorized: Provide a valid X-API-Key, Bearer token, or console session.",
			},
			401,
		);
	}

	if (
		result.method === "cloudflare-access" &&
		!["GET", "HEAD", "OPTIONS"].includes(ctx.req.method)
	) {
		const origin = ctx.req.header("origin");
		if (origin && origin !== new URL(ctx.req.url).origin) {
			return ctx.json(
				{ success: false, error: "Cross-origin management requests are forbidden." },
				403,
			);
		}
	}

	ctx.set("authMethod", result.method);
	ctx.set("everyAppUser", result.user);
	await next();
});
