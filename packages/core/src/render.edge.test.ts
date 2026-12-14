import { describe, expect, it } from "vitest";
import { decodePNG, loadFixture } from "../test/helpers.js";
import type { Program, SpriteOp } from "./ast.js";
import { parse } from "./index.js";
import {
	RenderError,
	type RenderedImage,
	type RenderOpts,
	render,
	renderPixels,
} from "./render.js";

function prog(src: string): Program {
	const { ast, errors } = parse(src);
	expect(errors).toEqual([]);
	if (!ast) throw new Error("expected non-null ast");
	return ast;
}

function px(src: string, opts?: RenderOpts): RenderedImage {
	return renderPixels(prog(src), opts);
}

const loc = { line: 1, col: 1 };
const RED = { type: "HexValue", hex: "#f00", loc } as const;

// The lexer rejects `-`, so negative coordinates are only reachable via a hand-built AST.
function opsProg(width: number, height: number, ops: SpriteOp[]): Program {
	return {
		type: "Program",
		palettes: [],
		sprites: [
			{ type: "SpriteDecl", name: "s", width, height, cells: [], ops, loc },
		],
	};
}

const get = (img: RenderedImage, x: number, y: number) => {
	const i = (y * img.width + x) * 4;
	return [...img.data.slice(i, i + 4)];
};

// '.' transparent, '#' opaque red, otherwise legend lookup keyed by "r,g,b,a".
function grid(img: RenderedImage, legend: Record<string, string> = {}): string {
	const rows: string[] = [];
	for (let y = 0; y < img.height; y++) {
		let row = "";
		for (let x = 0; x < img.width; x++) {
			const p = get(img, x, y);
			const key = p.join(",");
			row +=
				p[3] === 0 ? "." : key === "255,0,0,255" ? "#" : (legend[key] ?? "?");
		}
		rows.push(row);
	}
	return rows.join("\n");
}

const g = (...rows: string[]) => rows.join("\n");

function codeOf(fn: () => unknown): string {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(RenderError);
		return (e as RenderError).diagnostic.code;
	}
	throw new Error("expected throw");
}

function pointSet(img: RenderedImage): Set<string> {
	const s = new Set<string>();
	for (let y = 0; y < img.height; y++)
		for (let x = 0; x < img.width; x++)
			if (get(img, x, y)[3] !== 0) s.add(`${x},${y}`);
	return s;
}

describe("rect", () => {
	it("fills inclusive corners", () => {
		expect(grid(px("sprite s 5x4 { rect 1,1 3,2 #f00 }"))).toBe(
			g(".....", ".###.", ".###.", "....."),
		);
	});

	it("single pixel rect", () => {
		expect(grid(px("sprite s 3x3 { rect 1,1 1,1 #f00 }"))).toBe(
			g("...", ".#.", "..."),
		);
	});

	it.each([
		["x1<x0", "3,1 1,2"],
		["y1<y0", "1,2 3,1"],
		["both reversed", "3,2 1,1"],
		["anti-diagonal", "1,2 3,1"],
	])("corner order independent (%s)", (_n, corners) => {
		expect(grid(px(`sprite s 5x4 { rect ${corners} #f00 }`))).toBe(
			g(".....", ".###.", ".###.", "....."),
		);
	});

	it("fully out of bounds is a no-op", () => {
		const img = px("sprite s 4x4 { rect 10,10 20,20 #f00 }");
		expect(grid(img)).toBe(g("....", "....", "....", "...."));
	});

	it("partially out of bounds is clipped (bottom-right)", () => {
		expect(grid(px("sprite s 4x4 { rect 2,2 9,9 #f00 }"))).toBe(
			g("....", "....", "..##", "..##"),
		);
	});

	it("partially out of bounds is clipped (negative, via AST)", () => {
		const ast = opsProg(4, 4, [
			{
				type: "RectOp",
				x0: -3,
				y0: -3,
				x1: 1,
				y1: 1,
				value: RED,
				loc,
			},
		]);
		expect(grid(renderPixels(ast))).toBe(g("##..", "##..", "....", "...."));
	});

	it("rect fully covering the canvas from beyond all edges", () => {
		const ast = opsProg(2, 2, [
			{ type: "RectOp", x0: 5, y0: 5, x1: -5, y1: -5, value: RED, loc },
		]);
		expect(grid(renderPixels(ast))).toBe(g("##", "##"));
	});
});

describe("line", () => {
	it("horizontal", () => {
		expect(grid(px("sprite s 5x3 { line 0,1 4,1 #f00 }"))).toBe(
			g(".....", "#####", "....."),
		);
	});

	it("vertical", () => {
		expect(grid(px("sprite s 3x4 { line 1,0 1,3 #f00 }"))).toBe(
			g(".#.", ".#.", ".#.", ".#."),
		);
	});

	it("45 degrees both diagonals", () => {
		expect(
			grid(px("sprite s 4x4 { line 0,0 3,3 #f00 line 3,0 0,3 #f00 }")),
		).toBe(g("#..#", ".##.", ".##.", "#..#"));
	});

	it("shallow (7x3)", () => {
		expect(grid(px("sprite s 8x4 { line 0,0 7,3 #f00 }"))).toBe(
			g("##......", "..##....", "....##..", "......##"),
		);
	});

	it("steep (3x7)", () => {
		expect(grid(px("sprite s 4x8 { line 0,0 3,7 #f00 }"))).toBe(
			g("#...", "#...", ".#..", ".#..", "..#.", "..#.", "...#", "...#"),
		);
	});

	it("zero-length draws exactly one pixel", () => {
		expect(grid(px("sprite s 3x3 { line 1,1 1,1 #f00 }"))).toBe(
			g("...", ".#.", "..."),
		);
	});

	it("endpoint out of bounds is clipped per pixel, in-bounds part kept", () => {
		expect(grid(px("sprite s 4x4 { line 0,0 9,9 #f00 }"))).toBe(
			g("#...", ".#..", "..#.", "...#"),
		);
	});

	it("both endpoints out of bounds crossing the canvas", () => {
		const ast = opsProg(4, 4, [
			{ type: "LineOp", x0: -2, y0: 1, x1: 6, y1: 1, value: RED, loc },
		]);
		expect(grid(renderPixels(ast))).toBe(g("....", "####", "....", "...."));
	});

	it("fully out of bounds is a no-op", () => {
		expect(grid(px("sprite s 3x3 { line 5,5 9,9 #f00 }"))).toBe(
			g("...", "...", "..."),
		);
	});

	const endpoints: [string, string][] = [
		["0,0", "7,3"],
		["0,0", "7,2"],
		["0,0", "7,1"],
		["0,0", "3,7"],
		["0,0", "2,7"],
		["0,7", "7,0"],
		["1,0", "6,5"],
		["0,0", "7,7"],
		["0,3", "7,4"],
		["0,0", "5,2"],
		["0,0", "6,3"],
		["0,0", "5,4"],
		["2,0", "5,7"],
		["0,2", "7,5"],
	];
	for (const [a, b] of endpoints) {
		// Bresenham tie-breaking at exact half-steps depends on direction.
		const t = a === "0,0" && b === "6,3" ? it.fails : it;
		t(`reversed endpoints give an identical pixel set (${a} <-> ${b})`, () => {
			const fwd = pointSet(px(`sprite s 8x8 { line ${a} ${b} #f00 }`));
			const rev = pointSet(px(`sprite s 8x8 { line ${b} ${a} #f00 }`));
			expect([...rev].sort()).toEqual([...fwd].sort());
		});
	}

	// 14 of 63 endpoints from the origin differ when reversed, e.g. 0,0 6,3.
	it.fails("reversed endpoints give identical pixels for every pair (exhaustive)", () => {
		const bad: string[] = [];
		for (let x1 = 0; x1 < 8; x1++) {
			for (let y1 = 0; y1 < 8; y1++) {
				const fwd = pointSet(px(`sprite s 8x8 { line 0,0 ${x1},${y1} #f00 }`));
				const rev = pointSet(px(`sprite s 8x8 { line ${x1},${y1} 0,0 #f00 }`));
				if ([...fwd].sort().join("|") !== [...rev].sort().join("|"))
					bad.push(`0,0 ${x1},${y1}`);
			}
		}
		expect(bad).toEqual([]);
	});
});

describe("circle", () => {
	it("r=0 paints exactly the centre pixel", () => {
		expect(grid(px("sprite s 3x3 { circle 1,1 0 #f00 }"))).toBe(
			g("...", ".#.", "..."),
		);
	});

	it("r=1 is a plus shape", () => {
		expect(grid(px("sprite s 5x5 { circle 2,2 1 #f00 }"))).toBe(
			g(".....", "..#..", ".###.", "..#..", "....."),
		);
	});

	it("r=2", () => {
		expect(grid(px("sprite s 5x5 { circle 2,2 2 #f00 }"))).toBe(
			g("..#..", ".###.", "#####", ".###.", "..#.."),
		);
	});

	it("matches dx*dx+dy*dy <= r*r and is symmetric in all four quadrants", () => {
		for (let r = 0; r <= 3; r++) {
			const size = 2 * r + 1;
			const img = px(`sprite s ${size}x${size} { circle ${r},${r} ${r} #f00 }`);
			for (let y = 0; y < size; y++) {
				for (let x = 0; x < size; x++) {
					const dx = x - r;
					const dy = y - r;
					const expected = dx * dx + dy * dy <= r * r;
					expect(get(img, x, y)[3] !== 0, `r=${r} ${x},${y}`).toBe(expected);
					expect(get(img, x, y)).toEqual(get(img, size - 1 - x, y));
					expect(get(img, x, y)).toEqual(get(img, x, size - 1 - y));
				}
			}
		}
	});

	it("radius larger than the canvas floods it", () => {
		expect(grid(px("sprite s 3x3 { circle 1,1 9 #f00 }"))).toBe(
			g("###", "###", "###"),
		);
	});

	it("centre out of bounds still paints the intersecting part", () => {
		expect(grid(px("sprite s 4x4 { circle 5,1 2 #f00 }"))).toBe(
			g("....", "...#", "....", "...."),
		);
	});

	it("centre out of bounds (negative, via AST)", () => {
		const ast = opsProg(4, 4, [
			{ type: "CircleOp", cx: -1, cy: -1, r: 2, value: RED, loc },
		]);
		expect(grid(renderPixels(ast))).toBe(g("#...", "....", "....", "...."));
	});

	it("centre and disc entirely outside is a no-op", () => {
		expect(grid(px("sprite s 3x3 { circle 20,20 2 #f00 }"))).toBe(
			g("...", "...", "..."),
		);
	});

	it("negative radius throws render.bad_radius", () => {
		const ast = opsProg(3, 3, [
			{ type: "CircleOp", cx: 1, cy: 1, r: -1, value: RED, loc },
		]);
		expect(codeOf(() => renderPixels(ast))).toBe("render.bad_radius");
	});

	it("`.` punches a hole (ring)", () => {
		expect(grid(px("sprite s 5x5 { circle 2,2 2 #f00 circle 2,2 1 . }"))).toBe(
			g("..#..", ".#.#.", "#...#", ".#.#.", "..#.."),
		);
	});
});

describe("pixel", () => {
	it("sets a single pixel", () => {
		expect(grid(px("sprite s 3x2 { pixel 2,1 #f00 }"))).toBe(g("...", "..#"));
	});

	it.each(["3,0", "0,3", "99,99"])("out of bounds %s is a no-op", (c) => {
		const img = px(`sprite s 3x3 { pixel ${c} #f00 }`);
		expect(grid(img)).toBe(g("...", "...", "..."));
	});

	it("negative coordinates are a no-op (via AST)", () => {
		const ast = opsProg(3, 3, [
			{ type: "PixelOp", x: -1, y: 0, value: RED, loc },
			{ type: "PixelOp", x: 0, y: -1, value: RED, loc },
		]);
		expect(grid(renderPixels(ast))).toBe(g("...", "...", "..."));
	});
});

describe("fill and erase", () => {
	it("`fill .` leaves (0,0,0,0), not palette black", () => {
		const img = px(
			"palette p { black k #000000 }\nsprite s 2x2 palette=p { fill k fill . }",
		);
		for (let i = 0; i < 4; i++)
			expect(get(img, i % 2, i >> 1)).toEqual([0, 0, 0, 0]);
	});

	it("`.` erases only the targeted region", () => {
		const img = px("sprite s 3x1 { fill #f00 pixel 1,0 . }");
		expect(grid(img)).toBe("#.#");
		expect(get(img, 1, 0)).toEqual([0, 0, 0, 0]);
	});

	it("unpainted canvas is fully transparent (0,0,0,0)", () => {
		const img = px("sprite s 2x2 { pixel 9,9 #f00 }");
		expect([...img.data]).toEqual(new Array(16).fill(0));
	});

	it("later ops overwrite earlier ones", () => {
		const img = px("sprite s 1x1 { fill #f00 fill #0f0 }");
		expect(get(img, 0, 0)).toEqual([0, 255, 0, 255]);
	});
});

describe("alpha", () => {
	it("#rrggbbaa and #rgba parse to the exact RGBA bytes", () => {
		const img = px(
			"sprite s 4x1 { pixel 0,0 #ff000080 pixel 1,0 #f008 pixel 2,0 #00000000 pixel 3,0 #f00 }",
		);
		expect(get(img, 0, 0)).toEqual([255, 0, 0, 128]);
		expect(get(img, 1, 0)).toEqual([255, 0, 0, 136]);
		expect(get(img, 2, 0)).toEqual([0, 0, 0, 0]);
		expect(get(img, 3, 0)).toEqual([255, 0, 0, 255]);
	});

	it("partial alpha over empty canvas keeps its own alpha", () => {
		const img = px("sprite s 1x1 { fill #0000ff80 }");
		expect(get(img, 0, 0)).toEqual([0, 0, 255, 128]);
	});

	it("current behaviour: partial alpha REPLACES what is below", () => {
		const img = px("sprite s 1x1 { fill #ffffffff fill #00000080 }");
		expect(get(img, 0, 0)).toEqual([0, 0, 0, 128]);
	});

	// docs/guide/shape-ops.md and SKILL.md say partial alpha "tints what's beneath".
	// Source-over of 50% black on opaque white would be ~(127,127,127,255).
	it.fails("partial alpha blends with what is beneath (docs claim)", () => {
		const img = px("sprite s 1x1 { fill #ffffffff fill #00000080 }");
		const [r, g2, b, a] = get(img, 0, 0);
		expect(a).toBe(255);
		expect(Math.abs(r - 127)).toBeLessThanOrEqual(1);
		expect(Math.abs(g2 - 127)).toBeLessThanOrEqual(1);
		expect(Math.abs(b - 127)).toBeLessThanOrEqual(1);
	});
});

describe("flip", () => {
	it("flip h on even width", () => {
		expect(
			grid(px("sprite s 4x2 { pixel 0,0 #f00 pixel 1,1 #f00 flip h }")),
		).toBe(g("...#", "..#."));
	});

	it("flip h on odd width keeps the centre column", () => {
		const img = px("sprite s 3x2 { pixel 0,0 #f00 pixel 1,1 #f00 flip h }");
		expect(grid(img)).toBe(g("..#", ".#."));
	});

	it("flip v on even height", () => {
		expect(
			grid(px("sprite s 2x4 { pixel 0,0 #f00 pixel 1,1 #f00 flip v }")),
		).toBe(g("..", "..", ".#", "#."));
	});

	it("flip v on odd height keeps the middle row", () => {
		expect(
			grid(px("sprite s 2x3 { pixel 0,0 #f00 pixel 1,1 #f00 flip v }")),
		).toBe(g("..", ".#", "#."));
	});

	it("two flips restore the original", () => {
		const base = "pixel 0,0 #f00 rect 2,1 3,2 #0f0 pixel 1,3 #00f";
		const orig = px(`sprite s 5x4 { ${base} }`);
		for (const axis of ["h", "v"]) {
			const twice = px(`sprite s 5x4 { ${base} flip ${axis} flip ${axis} }`);
			expect([...twice.data]).toEqual([...orig.data]);
		}
		const both = px(`sprite s 5x4 { ${base} flip h flip v flip h flip v }`);
		expect([...both.data]).toEqual([...orig.data]);
	});

	it("flip on an empty canvas is a no-op", () => {
		const img = px("sprite s 3x3 { flip h flip v }");
		expect([...img.data]).toEqual(new Array(36).fill(0));
	});

	it("flip only moves already-drawn pixels; later ops are unaffected", () => {
		expect(
			grid(px("sprite s 3x1 { pixel 0,0 #f00 flip h pixel 0,0 #f00 }")),
		).toBe("#.#");
	});

	it("1-wide canvas flip h is identity", () => {
		expect(grid(px("sprite s 1x2 { pixel 0,1 #f00 flip h }"))).toBe(
			g(".", "#"),
		);
	});

	it("invalid axis throws render.bad_axis (via AST)", () => {
		const ast = opsProg(2, 2, [{ type: "FlipOp", axis: "x" as "h", loc }]);
		expect(codeOf(() => renderPixels(ast))).toBe("render.bad_axis");
	});
});

describe("scale", () => {
	const src = "sprite s 2x2 { pixel 0,0 #f00 pixel 1,1 #f00 }";

	it("scale 1 is the identity", () => {
		const img = px(src, { scale: 1 });
		expect([img.width, img.height]).toEqual([2, 2]);
		expect(grid(img)).toBe(g("#.", ".#"));
	});

	it("scale 2", () => {
		const img = px(src, { scale: 2 });
		expect([img.width, img.height]).toEqual([4, 4]);
		expect(grid(img)).toBe(g("##..", "##..", "..##", "..##"));
	});

	it("scale 3", () => {
		const img = px(src, { scale: 3 });
		expect([img.width, img.height]).toEqual([6, 6]);
		expect(grid(img)).toBe(
			g("###...", "###...", "###...", "...###", "...###", "...###"),
		);
	});

	it.each([
		0,
		-1,
		1.5,
		2.5,
		Number.NaN,
		Number.POSITIVE_INFINITY,
	])("scale %s throws render.bad_scale", (scale) => {
		expect(codeOf(() => px(src, { scale }))).toBe("render.bad_scale");
	});

	it("scales an 8x8 by 16 to 128x128 with exact block contents", () => {
		const img = px("sprite s 8x8 { pixel 7,7 #f00 }", { scale: 16 });
		expect([img.width, img.height]).toEqual([128, 128]);
		expect(get(img, 111, 111)).toEqual([0, 0, 0, 0]);
		expect(get(img, 112, 112)).toEqual([255, 0, 0, 255]);
		expect(get(img, 127, 127)).toEqual([255, 0, 0, 255]);
		expect(get(img, 127, 111)).toEqual([0, 0, 0, 0]);
	});

	// 1024x1024 at scale 16 is 16384^2 px: a 268M-element Rgba[] plus a 1 GiB buffer.
	// There is no cap on scale or canvas size, so that request exhausts memory instead
	// of producing a diagnostic.
	it.todo("rejects oversized output (scale/canvas cap) with a diagnostic");
});

describe("zero-size sprite", () => {
	it("renderPixels returns an empty image", () => {
		const img = px("sprite s 0x0 { }");
		expect([img.width, img.height, img.data.length]).toEqual([0, 0, 0]);
	});

	// render() crashes with a raw TypeError (pngjs leaves png.data null) instead of
	// a RenderError diagnostic or a valid PNG.
	it.fails("render() yields a RenderError or a valid PNG, not a TypeError", () => {
		try {
			render(prog("sprite s 0x0 { }"));
		} catch (e) {
			expect(e).toBeInstanceOf(RenderError);
		}
	});
});

describe("sprite selection and palettes", () => {
	const two =
		"palette a { red r #ff0000 }\npalette b { red r #0000ff }\n" +
		"sprite first 1x1 { r }\nsprite second 1x1 palette=b { r }\n";

	it("default picks the first sprite", () => {
		expect(get(px(two), 0, 0)).toEqual([255, 0, 0, 255]);
	});

	it("spriteName selects another sprite and its explicit palette", () => {
		expect(get(px(two, { spriteName: "second" }), 0, 0)).toEqual([
			0, 0, 255, 255,
		]);
	});

	it("unknown spriteName throws render.unknown_sprite", () => {
		expect(codeOf(() => px(two, { spriteName: "nope" }))).toBe(
			"render.unknown_sprite",
		);
	});

	it("unknown_sprite diagnostic has a real source location", () => {
		try {
			px(two, { spriteName: "nope" });
		} catch (e) {
			// Always reports 1:1; the hint lists available sprites.
			expect((e as RenderError).diagnostic.loc).toEqual({ line: 1, col: 1 });
			expect((e as RenderError).diagnostic.hint).toContain("first, second");
		}
	});

	it("sprite without palette= uses the first declared palette", () => {
		const p = "palette a { red r #ff0000 }\npalette b { red r #0000ff }\n";
		expect(get(px(`${p}sprite s 1x1 { r }`), 0, 0)).toEqual([255, 0, 0, 255]);
	});

	it("an unknown palette= throws render.unknown_palette", () => {
		expect(codeOf(() => px("sprite s 1x1 palette=zz { #f00 }"))).toBe(
			"render.unknown_palette",
		);
	});

	it("a short missing from the palette throws render.unknown_palette_ref", () => {
		expect(
			codeOf(() => px("palette a { red r #f00 }\nsprite s 1x1 { q }")),
		).toBe("render.unknown_palette_ref");
	});

	it("no palette at all: hex and `.` cells succeed", () => {
		const img = px("sprite s 2x1 { #f00 . }");
		expect(grid(img)).toBe("#.");
	});

	it("no palette at all: hex/`.` ops succeed", () => {
		expect(grid(px("sprite s 2x1 { fill #f00 pixel 1,0 . }"))).toBe("#.");
	});

	it("no palette at all: a palette short throws render.no_palette", () => {
		expect(codeOf(() => px("sprite s 1x1 { w }"))).toBe("render.no_palette");
		expect(codeOf(() => px("sprite s 1x1 { fill w }"))).toBe(
			"render.no_palette",
		);
	});

	it("a program with no sprites throws render.no_sprites", () => {
		expect(codeOf(() => px("palette a { red r #f00 }"))).toBe(
			"render.no_sprites",
		);
	});

	it("an empty body reports a cell-count mismatch (no 'empty sprite' rule)", () => {
		expect(codeOf(() => px("sprite s 2x2 { }"))).toBe(
			"render.cell_count_mismatch",
		);
	});

	it("mixing cells and ops throws render.mixed_body", () => {
		expect(codeOf(() => px("sprite s 2x1 { fill #f00 . . }"))).toBe(
			"render.mixed_body",
		);
	});
});

describe("cell grid", () => {
	it("too few cells: message says expected vs actual", () => {
		try {
			px("sprite s 2x2 { #f00 . . }");
			throw new Error("expected throw");
		} catch (e) {
			const d = (e as RenderError).diagnostic;
			expect(d.code).toBe("render.cell_count_mismatch");
			expect(d.message).toContain("declares 4 cells but has 3");
			expect((e as RenderError).message).toContain("2x2 (4 cells)");
		}
	});

	it("too many cells", () => {
		try {
			px("sprite s 2x2 { #f00 . . . . }");
			throw new Error("expected throw");
		} catch (e) {
			expect((e as RenderError).diagnostic.message).toContain(
				"declares 4 cells but has 5",
			);
		}
	});

	it("#hex (all lengths) and `.` cells render exactly, row-major", () => {
		const img = px("sprite s 3x2 { #f00 #00ff00 #0000ff80 . #fff #0f08 }");
		expect(get(img, 0, 0)).toEqual([255, 0, 0, 255]);
		expect(get(img, 1, 0)).toEqual([0, 255, 0, 255]);
		expect(get(img, 2, 0)).toEqual([0, 0, 255, 128]);
		expect(get(img, 0, 1)).toEqual([0, 0, 0, 0]);
		expect(get(img, 1, 1)).toEqual([255, 255, 255, 255]);
		expect(get(img, 2, 1)).toEqual([0, 255, 0, 136]);
	});

	it("invalid hex throws render.invalid_hex or fails to parse", () => {
		const { ast, errors } = parse("sprite s 1x1 { #ggg }");
		if (errors.length === 0 && ast) {
			expect(codeOf(() => renderPixels(ast))).toBe("render.invalid_hex");
		} else {
			expect(errors.length).toBeGreaterThan(0);
		}
	});
});

describe("determinism and goldens", () => {
	it("rendering the same program twice gives byte-identical PNGs", () => {
		const ast = prog(loadFixture("hero-8x8.pix"));
		const a = render(ast, { scale: 3 });
		const b = render(ast, { scale: 3 });
		expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
	});

	it("re-parsing the source gives byte-identical PNGs", () => {
		const src = loadFixture("hero-8x8.pix");
		expect(
			Buffer.from(render(prog(src))).equals(Buffer.from(render(prog(src)))),
		).toBe(true);
	});

	it.each(["check-2x2", "hero-8x8"])("%s still matches golden", (name) => {
		const actual = decodePNG(render(prog(loadFixture(`${name}.pix`))));
		const golden = decodePNG(`golden/${name}.png`);
		expect([actual.width, actual.height]).toEqual([
			golden.width,
			golden.height,
		]);
		expect(actual.data.equals(golden.data)).toBe(true);
	});
});
