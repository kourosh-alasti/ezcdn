import { describe, expect, it } from "vitest";
import {
	encodeKeyPath,
	getKeyBasename,
	normalizeObjectKey,
	normalizePrefix,
} from "../src/lib/keys";
import { buildContentDisposition, inferContentType } from "../src/lib/mime";

describe("Object key validation & normalization", () => {
	it("normalizes valid nested keys and strips leading/trailing slashes", () => {
		expect(normalizeObjectKey("/images/2026/hero.webp")).toEqual({
			ok: true,
			key: "images/2026/hero.webp",
		});
		expect(normalizeObjectKey("docs/report%20v1.pdf")).toEqual({
			ok: true,
			key: "docs/report v1.pdf",
		});
	});

	it("rejects path traversal, null bytes, backslashes, and empty segments", () => {
		expect(normalizeObjectKey("../secret.txt").ok).toBe(false);
		expect(normalizeObjectKey("images/../../etc/passwd").ok).toBe(false);
		expect(normalizeObjectKey("images//double.png").ok).toBe(false);
		expect(normalizeObjectKey("images\\windows.png").ok).toBe(false);
		expect(normalizeObjectKey("bad\0key.txt").ok).toBe(false);
		expect(normalizeObjectKey("").ok).toBe(false);
	});

	it("rejects reserved top-level prefixes to prevent route shadowing", () => {
		expect(normalizeObjectKey("api/v1/something").ok).toBe(false);
		expect(normalizeObjectKey("_console/hack.js").ok).toBe(false);
		expect(normalizeObjectKey("health").ok).toBe(false);
		// Non-root segments with those names are allowed
		expect(normalizeObjectKey("docs/api/spec.json")).toEqual({
			ok: true,
			key: "docs/api/spec.json",
		});
	});

	it("handles prefixes, encoding, and basenames", () => {
		expect(normalizePrefix("")).toEqual({ ok: true, key: "" });
		expect(normalizePrefix("/images/banners/")).toEqual({ ok: true, key: "images/banners/" });
		expect(encodeKeyPath("photos/my image #1.png")).toBe("photos/my%20image%20%231.png");
		expect(getKeyBasename("a/b/file.txt")).toBe("file.txt");
	});
});

describe("MIME inference & Content-Disposition", () => {
	it("infers MIME types from file extensions when missing or generic", () => {
		expect(inferContentType("logo.webp")).toBe("image/webp");
		expect(inferContentType("logo.webp", "application/octet-stream")).toBe("image/webp");
		expect(inferContentType("video.mp4")).toBe("video/mp4");
		expect(inferContentType("app.wasm")).toBe("application/wasm");
		expect(inferContentType("data.bin")).toBe("application/octet-stream");
		expect(inferContentType("custom.file", "application/vnd.custom")).toBe(
			"application/vnd.custom",
		);
	});

	it("builds safe Content-Disposition headers", () => {
		const header = buildContentDisposition("attachment", "report 2026.pdf");
		expect(header).toContain('attachment; filename="report 2026.pdf"');
		expect(header).toContain("filename*=UTF-8''report%202026.pdf");
	});
});
