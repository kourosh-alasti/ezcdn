import { createMiddleware } from "hono/factory";
import type { HonoContext } from "../ctx";

export const apiMiddleware = createMiddleware<HonoContext>(
  async (ctx, next) => {
    const apiKey = ctx.req.header("x-api-key");

    if (!apiKey || ctx.env.API_KEY !== apiKey) {
      return ctx.json(
        { message: "Unauthorized: Missing or invalid API Key" },
        401
      );
    }

    await next();
  }
);
