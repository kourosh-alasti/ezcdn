import { Scalar } from "@scalar/hono-api-reference";
import { Hono } from "hono";
import type { HonoContext } from "../ctx";

const docs = new Hono<HonoContext>();

docs.get(
	"/",
	Scalar({
		theme: "kepler",
		url: "/api/v1/openapi.json",
		pageTitle: "ezcdn API Reference",
	}),
);

export { docs };
