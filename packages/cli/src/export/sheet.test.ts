import { describe, expect, it } from "vitest";
import { atlasJson, packSheet, parseSheetLayout } from "./sheet.js";

const solid = (name: string, w: number, h: number, v: number) => ({
	name,
	width: w,
	height: h,
	data: new Uint8Array(w * h * 4).fill(v),
});
const imgs = [solid("a", 2, 2, 1), solid("b", 3, 1, 2), solid("c", 1, 1, 3)];

describe("packSheet", () => {
	it("packs horizontally", () => {
		const s = packSheet(imgs, { kind: "horizontal" });
		expect([s.width, s.height]).toEqual([6, 2]);
		expect(atlasJson(s.atlas)).toMatchInlineSnapshot(`
			"{
			  "frames": [
			    {
			      "name": "a",
			      "x": 0,
			      "y": 0,
			      "w": 2,
			      "h": 2
			    },
			    {
			      "name": "b",
			      "x": 2,
			      "y": 0,
			      "w": 3,
			      "h": 1
			    },
			    {
			      "name": "c",
			      "x": 5,
			      "y": 0,
			      "w": 1,
			      "h": 1
			    }
			  ]
			}
			"
		`);
		expect(s.data[(0 * 6 + 2) * 4]).toBe(2);
		expect(s.data[(1 * 6 + 2) * 4]).toBe(0);
	});

	it("packs a grid with per-row heights", () => {
		const s = packSheet(imgs, { kind: "grid", cols: 2 });
		expect([s.width, s.height]).toEqual([5, 3]);
		expect(s.atlas.frames.map((f) => [f.name, f.x, f.y])).toEqual([
			["a", 0, 0],
			["b", 2, 0],
			["c", 0, 2],
		]);
		expect(s.data[(2 * 5 + 0) * 4]).toBe(3);
	});
});

describe("parseSheetLayout", () => {
	it("parses specs", () => {
		expect(parseSheetLayout(true)).toEqual({ kind: "horizontal" });
		expect(parseSheetLayout("grid:3")).toEqual({ kind: "grid", cols: 3 });
		expect(() => parseSheetLayout("grid:0")).toThrow();
		expect(() => parseSheetLayout("wat")).toThrow();
	});
});
