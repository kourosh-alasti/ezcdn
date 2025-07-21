import { z } from "../lib/extended-zod";

const querySchema = z
  .object({ test: z.string().optional().meta() })
  .meta({ ref: "Query" });

const responseSchema = z.string().meta({ example: "Test" });

import { Hono } from "hono";
import { describeRoute } from "hono-openapi";
import { resolver, validator as zodValidator } from "hono-openapi/zod";

const test = new Hono();

test.get(
  "/",
  describeRoute({
    description: "Test Route",
    responses: {
      200: {
        description: "Success",
        content: { "text/plain": { schema: resolver(responseSchema) } },
      },
    },
  }),
  zodValidator("query", querySchema),
  (ctx) => {
    const query = ctx.req.valid("query");
    return ctx.text(`Hello ${query?.test ?? "Hono"}!`);
  }
);

export { test };
