import type { env } from "cloudflare:workers";
import type { R2Bucket } from "@cloudflare/workers-types";

type Bindings = env & {
  ASSET_BUCKET: R2Bucket;
};

type HonoVariables = { apiKey: string };

export type HonoContext = { Variables: HonoVariables; Bindings: Bindings };
