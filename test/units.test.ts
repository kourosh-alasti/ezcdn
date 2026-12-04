import { describe, expect, it } from "vitest";
import { getConfig } from "../src/ctx";
import {
	buildObjectUrlPath,
	decodeAndValidateObjectKey,
	decodeBase64UrlKey,
	encodeKeyPath,
	getKeyBasename,
	validateObjectKey,
	validatePrefix,
} from "../src/lib/keys";
import { buildContentDisposition, inferContentType } from "../src/lib/mime";

describe("Upload limit configuration", () => {
	it("accepts standalone numeric and EveryApp string bindings", () => {
		expect(getConfig({ MAX_UPLOAD_SIZE: 1024 }).maxUploadSize).toBe(1024);
		expect(getConfig({ MAX_UPLOAD_SIZE: 0 }).maxUploadSize).toBe(0);
		expect(getConfig({ MAX_UPLOAD_SIZE: " 1024 " }).maxUploadSize).toBe(1024);
		expect(getConfig({ MAX_UPLOAD_SIZE: " " }).maxUploadSize).toBe(104857600);
	});
});

describe("Object key validation & normalization", () => {
	it("preserves literal percent sequences in validateObjectKey while decoding URL paths once", () => {
		expect(validateObjectKey("docs/report%20final.pdf")).toEqual({
			ok: true,
			key: "docs/report%20final.pdf",
		});
		expect(validateObjectKey("docs/100%-organic.txt")).toEqual({
			ok: true,
			key: "docs/100%-organic.txt",
		});
		expect(decodeAndValidateObjectKey("/images/2026/hero.webp")).toEqual({
			ok: true,
			key: "images/2026/hero.webp",
		});
		expect(decodeAndValidateObjectKey("docs/report%20v1.pdf")).toEqual({
			ok: true,
			key: "docs/report v1.pdf",
		});
		expect(decodeAndValidateObjectKey("docs/report%2520final.pdf")).toEqual({
			ok: true,
			key: "docs/report%20final.pdf",
		});
	});

	it("rejects path traversal, null bytes, backslashes, folder markers, and empty segments", () => {
		expect(validateObjectKey("../secret.txt").ok).toBe(false);
		expect(validateObjectKey("images/../../etc/passwd").ok).toBe(false);
		expect(validateObjectKey("images//double.png").ok).toBe(false);
		expect(validateObjectKey("images\\windows.png").ok).toBe(false);
		expect(validateObjectKey("bad\0key.txt").ok).toBe(false);
		// Folder marker basename is rejected on write destinations, while pre-existing paths remain readable
		expect(validateObjectKey("assets/.ezcdn_folder", { rejectFolderMarkerBasename: true }).ok).toBe(
			false,
		);
		expect(validateObjectKey("project/.ezcdn_folder/report.txt").ok).toBe(true);
		expect(validateObjectKey("").ok).toBe(false);
		expect(decodeAndValidateObjectKey("images/a%2Fb.png").ok).toBe(false);
	});

	it("rejects reserved top-level prefixes to prevent route shadowing", () => {
		expect(validateObjectKey("api/v1/something").ok).toBe(false);
		expect(validateObjectKey("_console/hack.js").ok).toBe(false);
		expect(validateObjectKey("o/file.txt").ok).toBe(false);
		expect(validateObjectKey("_b64/abc").ok).toBe(false);
		expect(validateObjectKey("health").ok).toBe(false);
		// Non-root segments with those names are allowed
		expect(validateObjectKey("docs/api/spec.json")).toEqual({
			ok: true,
			key: "docs/api/spec.json",
		});
	});

	it("handles prefixes, encoding, base64url /o/ encoding for % keys, and basenames", () => {
		expect(validatePrefix("")).toEqual({ ok: true, key: "" });
		expect(validatePrefix("/images/banners/")).toEqual({ ok: true, key: "images/banners/" });
		expect(validatePrefix("reports/100%/")).toEqual({ ok: true, key: "reports/100%/" });
		expect(encodeKeyPath("photos/my image #1.png")).toBe("photos/my%20image%20%231.png");
		expect(getKeyBasename("a/b/file.txt")).toBe("file.txt");

		const path = buildObjectUrlPath("docs/100%-organic.txt", "/o");
		expect(path.startsWith("/o/_b64/")).toBe(true);
		expect(path).not.toContain("%");
		expect(decodeBase64UrlKey(path.slice("/o/_b64/".length))).toEqual({
			ok: true,
			key: "docs/100%-organic.txt",
		});
	});
});

describe("MIME inference & Content-Disposition", () => {
	it("infers MIME types from file extensions when missing or generic", () => {
		expect(inferContentType("logo.webp")).toBe("image/webp");
		expect(inferContentType("logo.webp", "application/octet-stream")).toBe("image/webp");
		expect(inferContentType("video.mp4")).toBe("video/mp4");
		expect(inferContentType("app.wasm")).toBe("application/wasm");
		expect(inferContentType("data.bin")).toBe("application/octet-stream");
		expect(inferContentType("file.constructor")).toBe("application/octet-stream");
		expect(inferContentType("file.toString")).toBe("application/octet-stream");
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
