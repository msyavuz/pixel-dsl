import {
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFmt } from "./fmt.js";

const MESSY = "palette p{a a #000}\nsprite s 1x1 palette=p{a}\n";
const CLEAN =
	"palette p {\n  a a #000\n}\n\nsprite s 1x1 palette=p {\n  a\n}\n";

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pixel-fmt-"));
	vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterEach(() => {
	vi.restoreAllMocks();
	rmSync(dir, { recursive: true, force: true });
});

describe("runFmt", () => {
	it("rewrites unformatted files", () => {
		const f = join(dir, "a.pix");
		writeFileSync(f, MESSY);
		const r = runFmt({ files: [f] });
		expect(r).toEqual({ ok: true, changed: [f] });
		expect(readFileSync(f, "utf8")).toBe(CLEAN);
	});

	it("does not touch already-formatted files", () => {
		const f = join(dir, "a.pix");
		writeFileSync(f, CLEAN);
		const old = new Date(2000, 0, 1);
		utimesSync(f, old, old);
		const r = runFmt({ files: [f] });
		expect(r).toEqual({ ok: true, changed: [] });
		expect(statSync(f).mtime).toEqual(old);
	});

	it("--check fails on unformatted input without writing", () => {
		const f = join(dir, "a.pix");
		writeFileSync(f, MESSY);
		const r = runFmt({ files: [f], check: true });
		expect(r.ok).toBe(false);
		expect(readFileSync(f, "utf8")).toBe(MESSY);
	});

	it("--check passes on formatted input", () => {
		const f = join(dir, "a.pix");
		writeFileSync(f, CLEAN);
		expect(runFmt({ files: [f], check: true }).ok).toBe(true);
	});

	it("reports parse errors, fails, and still formats other files", () => {
		const bad = join(dir, "bad.pix");
		const good = join(dir, "good.pix");
		writeFileSync(bad, "palette nes {");
		writeFileSync(good, MESSY);
		const r = runFmt({ files: [bad, good] });
		expect(r.ok).toBe(false);
		expect(readFileSync(bad, "utf8")).toBe("palette nes {");
		expect(readFileSync(good, "utf8")).toBe(CLEAN);
	});
});
