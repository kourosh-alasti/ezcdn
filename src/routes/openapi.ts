import { Hono } from "hono";
import { openAPISpecs } from "hono-openapi";

const openapi = new Hono().basePath("/openapi");

openapi.get(
  "/",
  openAPISpecs(openapi, {
    documentation: {
      info: {
        title: "EzCDN",
        version: "1.0.0",
        description: "Static Asset Serving API",
      },
      servers: [
        {
          url: "http://localhost:8787",
          description: "Local Environment Server",
        },
      ],
    },
  })
);

export { openapi };
