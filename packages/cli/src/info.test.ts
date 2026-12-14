import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatInfo, inspect } from "./info.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (n: string) =>
	readFileSync(join(here, "..", "fixtures", n), "utf8");
const core = (n: string) =>
	readFileSync(join(here, "..", "..", "core", "fixtures", n), "utf8");

describe("inspect", () => {
	it("describes check-2x2", () => {
		const { info } = inspect(fixture("check-2x2.pix"));
		expect(info).toEqual({
			palettes: [
				{ name: "mono", entryCount: 2, swatches: ["#000000", "#ffffff"] },
			],
			sprites: [
				{
					name: "check",
					width: 2,
					height: 2,
					palette: "mono",
					body: "cells",
					opCount: 0,
					colours: ["#000000", "#ffffff"],
					bbox: { x0: 0, y0: 0, x1: 1, y1: 1 },
				},
			],
		});
	});

	it("computes the bbox of non-transparent pixels in hero-8x8", () => {
		const { info } = inspect(core("hero-8x8.pix"));
		const hero = info?.sprites[0];
		expect(hero?.bbox).toEqual({ x0: 1, y0: 0, x1: 6, y1: 7 });
		expect(hero?.colours).toContain("#fcc9b9");
	});

	it("handles ops-only sprites and transparent margins", () => {
		const { info } = inspect(
			"palette p { red r #ff0000 }\nsprite s 8x8 palette=p { rect 2,3 4,5 r\npixel 7,7 r }",
		);
		expect(info?.sprites[0]).toMatchObject({
			body: "ops",
			opCount: 2,
			colours: ["#ff0000"],
			bbox: { x0: 2, y0: 3, x1: 7, y1: 7 },
		});
	});

	it("reports an error field when a sprite cannot render", () => {
		const { info } = inspect(
			"palette p { a a #000 }\nsprite s 2x2 palette=p { a }",
		);
		expect(info?.sprites[0].error).toMatch(/declares/);
		expect(info?.sprites[0].bbox).toBeNull();
	});

	it("returns diagnostics on parse failure", () => {
		const r = inspect("palette nes {");
		expect(r.info).toBeUndefined();
		expect(r.errors.length).toBeGreaterThan(0);
	});

	it("renders human output and JSON round-trips", () => {
		const { info } = inspect(fixture("check-2x2.pix"));
		if (!info) throw new Error("no info");
		expect(formatInfo(info)).toBe(
			[
				"palettes (1)",
				"  mono: 2 entries  #000000 #ffffff",
				"sprites (1)",
				"  check: 2x2 palette=mono body=cells",
				"    colours: #000000 #ffffff",
				"    bbox: 0,0 1,1",
			].join("\n"),
		);
		expect(JSON.parse(JSON.stringify(info))).toEqual(info);
	});
});
