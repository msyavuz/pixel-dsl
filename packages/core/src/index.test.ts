import { describe, expect, it } from "vitest";
import { decodePNG, loadFixture } from "../test/helpers.js";
import { parse, render } from "./index.js";
import { renderPixels } from "./render.js";

describe("public API (parse + render)", () => {
	const PAL = "palette p { black k #000 white w #fff }\n";
	const painted = (src: string) => {
		const { ast, errors } = parse(PAL + src);
		expect(errors).toEqual([]);
		const px = renderPixels(ast as never);
		const out: string[] = [];
		for (let y = 0; y < px.height; y++)
			for (let x = 0; x < px.width; x++)
				if (px.data[(y * px.width + x) * 4] === 255) out.push(`${x},${y}`);
		return out;
	};

	it("clips rect with negative coords", () => {
		const out = painted("sprite a 4x4 { fill k\n rect -1,-1 2,2 w }");
		expect(out).toHaveLength(9);
		expect(out).toContain("0,0");
		expect(out).toContain("2,2");
		expect(out).not.toContain("3,3");
	});

	it("clips pixel, line and circle with negative coords", () => {
		expect(painted("sprite a 4x4 { fill k\n pixel -1,0 w }")).toEqual([]);
		expect(painted("sprite a 4x4 { fill k\n pixel 0,-0 w }")).toEqual(["0,0"]);
		expect(painted("sprite a 4x4 { fill k\n line -3,1 3,1 w }")).toHaveLength(
			4,
		);
		const c = painted("sprite a 4x4 { fill k\n circle -2,3 3 w }");
		expect(c).toContain("0,3");
		expect(c).toContain("0,1");
		expect(c).not.toContain("1,0");
	});

	it("rejects negative radius with a diagnostic", () => {
		const { ast, errors } = parse(PAL + "sprite a 4x4 { circle 1,1 -3 w }");
		expect(ast).toBeNull();
		expect(errors[0].code).toBe("parse.negative_radius");
		expect(errors[0].hint).toBeTruthy();
	});

	it("rejects negative or zero dimensions with a diagnostic", () => {
		for (const dims of ["-4x4", "4x-4", "0x4"]) {
			const { ast, errors } = parse(PAL + `sprite a ${dims} { fill k }`);
			expect(ast).toBeNull();
			expect(errors[0].code).toBe("parse.bad_dimension");
			expect(errors[0].hint).toBeTruthy();
		}
	});

	it("round-trips hero-8x8 source through parse and render to the golden PNG", () => {
		const { ast, errors } = parse(loadFixture("hero-8x8.pix"));
		expect(errors).toEqual([]);
		if (!ast) throw new Error("expected non-null ast");
		const actual = decodePNG(render(ast));
		const golden = decodePNG("golden/hero-8x8.png");
		expect(actual.data).toEqual(golden.data);
	});

	it("returns Diagnostic[] (not throws) on parse failure", () => {
		const { ast, errors } = parse("palette nes {");
		expect(ast).toBeNull();
		expect(errors.length).toBeGreaterThan(0);
		expect(errors[0]).toMatchObject({
			code: expect.any(String),
			severity: "error",
			loc: { line: expect.any(Number), col: expect.any(Number) },
		});
	});
});
