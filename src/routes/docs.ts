import { Scalar } from "@scalar/hono-api-reference";
import { Hono } from "hono";

const docs = new Hono().basePath("/docs");

docs.get("/", Scalar({ theme: "elysiajs", url: "/openapi" }));

export { docs };
