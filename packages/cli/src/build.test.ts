import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildFiles, compile, inferFormat, runBuild } from "./build.js";

const FIXTURES = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"fixtures",
);

describe("compile", () => {
	it("returns bytes for valid source", () => {
		const { bytes, errors } = compile(
			"palette p { a a #000 } sprite x 1x1 palette=p { a }",
		);
		expect(errors).toEqual([]);
		expect(bytes).toBeInstanceOf(Uint8Array);
		if (!bytes) throw new Error("expected bytes");
		expect(bytes.length).toBeGreaterThan(0);
	});

	it("returns errors for invalid source (parse failure)", () => {
		const { bytes, errors } = compile("palette nes {");
		expect(bytes).toBeUndefined();
		expect(errors.length).toBeGreaterThan(0);
		expect(errors[0].severity).toBe("error");
	});

	it("returns a diagnostic when the renderer rejects the AST", () => {
		const { bytes, errors } = compile(
			"palette p { a a #000 } sprite x 1x1 palette=p { a }",
			{ spriteName: "nope" },
		);
		expect(bytes).toBeUndefined();
		expect(errors[0].code).toBe("render.unknown_sprite");
	});

	it("threads the scale option through to the renderer", () => {
		const small = compile("sprite x 1x1 { #ff0000 }").bytes;
		const large = compile("sprite x 1x1 { #ff0000 }", { scale: 8 }).bytes;
		if (!small || !large) throw new Error("expected bytes");
		expect(large.length).toBeGreaterThan(small.length);
	});
});

describe("runBuild", () => {
	let tmp: string;

	beforeEach(() => {
		tmp = mkdtempSync(join(tmpdir(), "pixel-dsl-cli-"));
	});

	afterEach(() => {
		rmSync(tmp, { recursive: true, force: true });
	});

	it("writes a PNG file on success", () => {
		const out = join(tmp, "check.png");
		const result = runBuild({
			input: join(FIXTURES, "check-2x2.pix"),
			output: out,
		});
		expect(result.ok).toBe(true);
		expect(readFileSync(out).subarray(0, 8)).toEqual(
			Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), // PNG magic
		);
	});

	it("returns ok=false and does not write output on compile failure", () => {
		const bad = join(tmp, "bad.pix");
		writeFileSync(bad, "palette nes {");
		const out = join(tmp, "bad.png");
		const result = runBuild({ input: bad, output: out });
		expect(result.ok).toBe(false);
		expect(result.errors.length).toBeGreaterThan(0);
		expect(() => readFileSync(out)).toThrow();
	});
});

describe("formats", () => {
	let tmp: string;
	beforeEach(() => {
		tmp = mkdtempSync(join(tmpdir(), "pixel-dsl-cli-"));
	});
	afterEach(() => {
		rmSync(tmp, { recursive: true, force: true });
	});
	const multi = join(FIXTURES, "multi.pix");

	it("infers format from extension and rejects others", () => {
		expect(inferFormat("a.PNG")).toBe("png");
		expect(inferFormat("a.svg")).toBe("svg");
		expect(inferFormat("a.gif")).toBe("gif");
		expect(() => inferFormat("a.bmp")).toThrow(/cannot infer/);
		expect(() => inferFormat("a")).toThrow(/cannot infer/);
	});

	it("writes a deterministic svg", () => {
		const a = join(tmp, "a.svg");
		const b = join(tmp, "b.svg");
		const input = join(FIXTURES, "check-2x2.pix");
		expect(runBuild({ input, output: a, scale: 4 }).ok).toBe(true);
		expect(runBuild({ input, output: b, scale: 4 }).ok).toBe(true);
		const svg = readFileSync(a, "utf8");
		expect(svg).toContain('viewBox="0 0 2 2" width="8" height="8"');
		expect(svg).toBe(readFileSync(b, "utf8"));
	});

	it("writes a sheet png and atlas json", () => {
		const out = join(tmp, "s.png");
		expect(runBuild({ input: multi, output: out, sheet: true }).ok).toBe(true);
		const png = readFileSync(out);
		expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([6, 2]);
		expect(JSON.parse(readFileSync(join(tmp, "s.json"), "utf8"))).toEqual({
			frames: [
				{ name: "one", x: 0, y: 0, w: 2, h: 2 },
				{ name: "two", x: 2, y: 0, w: 3, h: 1 },
				{ name: "three", x: 5, y: 0, w: 1, h: 1 },
			],
		});
	});

	it("supports grid:2 and scale in sheets", () => {
		const out = join(tmp, "g.png");
		runBuild({ input: multi, output: out, sheet: "grid:2", scale: 2 });
		const atlas = JSON.parse(readFileSync(join(tmp, "g.json"), "utf8"));
		expect(atlas.frames[2]).toEqual({ name: "three", x: 0, y: 4, w: 2, h: 2 });
	});

	it("rejects --sheet with non-png output and bad layouts", () => {
		const src = readFileSync(multi, "utf8");
		expect(() =>
			buildFiles(src, { input: "x", output: "a.svg", sheet: true }),
		).toThrow(/requires a .png/);
		expect(() =>
			buildFiles(src, { input: "x", output: "a.png", sheet: "grid:0" }),
		).toThrow(/grid:N/);
	});

	it("writes a gif with one frame per sprite", () => {
		const out = join(tmp, "a.gif");
		expect(runBuild({ input: multi, output: out, fps: 4 }).ok).toBe(true);
		const buf = readFileSync(out);
		expect(buf.subarray(0, 6).toString()).toBe("GIF89a");
		expect([buf.readUInt16LE(6), buf.readUInt16LE(8)]).toEqual([3, 2]);
		const again = join(tmp, "b.gif");
		runBuild({ input: multi, output: again, fps: 4 });
		expect(readFileSync(again)).toEqual(buf);
	});
});
