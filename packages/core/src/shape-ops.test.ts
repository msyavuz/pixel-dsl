import { describe, expect, it } from "vitest";
import { parse } from "./index.js";
import { type RenderError, renderPixels } from "./render.js";

const GLYPHS: Record<string, string> = {
	"255,0,0,255": "R",
	"0,0,255,255": "B",
	"255,255,255,255": "#",
	"0,0,0,0": ".",
};

function grid(source: string): string {
	const { ast, errors } = parse(source);
	expect(errors).toEqual([]);
	if (!ast) throw new Error("expected ast");
	const { width, height, data } = renderPixels(ast);
	const rows: string[] = [];
	for (let y = 0; y < height; y++) {
		let row = "";
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			row += GLYPHS[`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`];
		}
		rows.push(row);
	}
	return rows.join("\n");
}

function renderError(source: string): RenderError {
	const { ast } = parse(source);
	try {
		renderPixels(ast as NonNullable<typeof ast>);
	} catch (e) {
		return e as RenderError;
	}
	throw new Error("expected throw");
}

const W = "#ffffff";
const R = "#ff0000";
const B = "#0000ff";

describe("mirror", () => {
	it("h, even width: left half copied mirrored onto right", () => {
		expect(
			grid(`sprite s 4x1 { pixel 0,0 ${R} pixel 1,0 ${B} mirror h }`),
		).toBe("RBBR");
	});

	it("h, odd width: centre column untouched", () => {
		expect(
			grid(
				`sprite s 5x1 { pixel 0,0 ${R} pixel 1,0 ${B} pixel 2,0 ${W} mirror h }`,
			),
		).toBe("RB#BR");
	});

	it("h overwrites the right half, including with transparent", () => {
		expect(
			grid(`sprite s 4x1 { pixel 0,0 ${R} pixel 3,0 ${B} mirror h }`),
		).toBe("R..R");
	});

	it("v, even height", () => {
		expect(
			grid(`sprite s 2x4 { pixel 0,0 ${R} pixel 1,1 ${B} mirror v }`),
		).toBe("R.\n.B\n.B\nR.");
	});

	it("v, odd height: centre row untouched", () => {
		expect(
			grid(
				`sprite s 1x3 { pixel 0,0 ${R} pixel 0,1 ${B} pixel 0,2 ${W} mirror v }`,
			),
		).toBe("R\nB\nR");
	});

	it("1-wide sprite is unchanged by mirror h", () => {
		expect(grid(`sprite s 1x1 { pixel 0,0 ${R} mirror h }`)).toBe("R");
	});

	it("rejects a bad axis and hints at mirror", () => {
		const e = renderError("sprite s 2x2 { fill #fff mirror z }");
		expect(e.diagnostic.code).toBe("render.bad_axis");
		expect(e.diagnostic.hint).toContain("mirror h");
	});
});

describe("outline", () => {
	it("draws a 1px hollow rect by default", () => {
		expect(grid(`sprite s 5x4 { outline 0,0 4,3 ${W} }`)).toBe(
			"#####\n#...#\n#...#\n#####",
		);
	});

	it("honours thickness", () => {
		expect(grid(`sprite s 6x6 { outline 0,0 5,5 ${W} 2 }`)).toBe(
			"######\n######\n##..##\n##..##\n######\n######",
		);
	});

	it("fills the rect when thickness swallows the interior", () => {
		expect(grid(`sprite s 5x4 { outline 0,0 4,3 ${W} 2 }`)).toBe(
			"#####\n#####\n#####\n#####",
		);
	});

	it("normalises swapped corners", () => {
		expect(grid(`sprite s 5x4 { outline 4,3 0,0 ${W} }`)).toBe(
			grid(`sprite s 5x4 { outline 0,0 4,3 ${W} }`),
		);
	});

	it("is a single row/column when the rect is 1px thick", () => {
		expect(grid(`sprite s 4x3 { outline 0,1 3,1 ${W} }`)).toBe(
			"....\n####\n....",
		);
	});

	it("clips: edges beyond the canvas are not drawn", () => {
		expect(grid(`sprite s 4x4 { outline 1,1 9,9 ${W} }`)).toBe(
			"....\n.###\n.#..\n.#..",
		);
	});

	it("draws nothing for a fully off-canvas rect", () => {
		expect(grid(`sprite s 3x3 { outline 10,10 20,20 ${W} }`)).toBe(
			"...\n...\n...",
		);
	});

	it("rejects thickness 0", () => {
		expect(
			renderError(`sprite s 3x3 { outline 0,0 2,2 ${W} 0 }`).diagnostic.code,
		).toBe("render.bad_thickness");
	});

	it("does not erase the interior", () => {
		expect(grid(`sprite s 3x3 { fill ${R} outline 0,0 2,2 ${W} }`)).toBe(
			"###\n#R#\n###",
		);
	});
});

describe("ellipse", () => {
	it("rx > ry, odd canvas", () => {
		expect(grid(`sprite s 7x3 { ellipse 3,1 3,1 ${W} }`)).toBe(
			"...#...\n#######\n...#...",
		);
	});

	it("rx < ry", () => {
		expect(grid(`sprite s 3x7 { ellipse 1,3 1,3 ${W} }`)).toBe(
			".#.\n.#.\n.#.\n###\n.#.\n.#.\n.#.",
		);
	});

	it("rx = ry matches circle exactly", () => {
		for (const r of [0, 1, 2, 3, 5, 8]) {
			expect(grid(`sprite s 21x21 { ellipse 10,10 ${r},${r} ${W} }`)).toBe(
				grid(`sprite s 21x21 { circle 10,10 ${r} ${W} }`),
			);
		}
	});

	it("circle r=2", () => {
		expect(grid(`sprite s 5x5 { circle 2,2 2 ${W} }`)).toBe(
			"..#..\n.###.\n#####\n.###.\n..#..",
		);
	});

	it("zero radius on one axis gives a line", () => {
		expect(grid(`sprite s 5x3 { ellipse 2,1 2,0 ${W} }`)).toBe(
			".....\n#####\n.....",
		);
	});

	it("zero radii give a single pixel", () => {
		expect(grid(`sprite s 3x3 { ellipse 1,1 0,0 ${W} }`)).toBe("...\n.#.\n...");
	});

	it("clips when the centre is off canvas", () => {
		expect(grid(`sprite s 4x4 { ellipse 0,0 2,1 ${W} }`)).toBe(
			"###.\n#...\n....\n....",
		);
	});

	it("draws nothing when entirely off canvas", () => {
		expect(grid(`sprite s 3x3 { ellipse 20,20 2,2 ${W} }`)).toBe(
			"...\n...\n...",
		);
	});
});

describe("ring", () => {
	it("r=2 default thickness", () => {
		expect(grid(`sprite s 5x5 { ring 2,2 2 ${W} }`)).toBe(
			"..#..\n.#.#.\n#...#\n.#.#.\n..#..",
		);
	});

	it("r=3 thickness 2", () => {
		expect(grid(`sprite s 7x7 { ring 3,3 3 ${W} 2 }`)).toBe(
			[
				"...#...",
				".#####.",
				".##.##.",
				"##...##",
				".##.##.",
				".#####.",
				"...#...",
			].join("\n"),
		);
	});

	it("thickness >= r gives a filled disc", () => {
		expect(grid(`sprite s 5x5 { ring 2,2 2 ${W} 2 }`)).toBe(
			grid(`sprite s 5x5 { circle 2,2 2 ${W} }`),
		);
		expect(grid(`sprite s 5x5 { ring 2,2 2 ${W} 9 }`)).toBe(
			grid(`sprite s 5x5 { circle 2,2 2 ${W} }`),
		);
	});

	it("matches the carve-with-transparent idiom", () => {
		expect(grid(`sprite s 11x11 { ring 5,5 4 ${W} }`)).toBe(
			grid(`sprite s 11x11 { circle 5,5 4 ${W} circle 5,5 3 . }`),
		);
	});

	it("does not erase the interior", () => {
		expect(grid(`sprite s 5x5 { fill ${R} ring 2,2 2 ${W} }`)).toContain("#R#");
	});

	it("r=0 is a single pixel", () => {
		expect(grid(`sprite s 3x3 { ring 1,1 0 ${W} }`)).toBe("...\n.#.\n...");
	});

	it("clips partially off canvas", () => {
		expect(grid(`sprite s 3x3 { ring 0,0 2 ${W} }`)).toBe("..#\n.#.\n#..");
	});

	it("rejects thickness 0", () => {
		expect(
			renderError(`sprite s 3x3 { ring 1,1 1 ${W} 0 }`).diagnostic.code,
		).toBe("render.bad_thickness");
	});
});

describe("parsing", () => {
	it("keeps new keywords out of identifiers but allows prefixes", () => {
		const { errors } = parse(
			"palette p { ringo r #fff } sprite outlined 1x1 palette=p { r }",
		);
		expect(errors).toEqual([]);
	});

	it("an op after a trailing thickness still parses", () => {
		const { ast, errors } = parse(
			`sprite s 4x4 { outline 0,0 3,3 ${W} 2 ring 1,1 1 ${W} 1 rect 0,0 1,1 ${W} }`,
		);
		expect(errors).toEqual([]);
		expect(ast?.sprites[0].ops.map((o) => o.type)).toEqual([
			"OutlineOp",
			"RingOp",
			"RectOp",
		]);
	});

	it("builds AST with default thickness 1", () => {
		const { ast } = parse(
			`sprite s 4x4 { outline 0,0 3,3 ${W} ring 1,1 2 ${W} 3 }`,
		);
		expect(ast?.sprites[0].ops).toMatchObject([
			{ type: "OutlineOp", x0: 0, y1: 3, thickness: 1 },
			{ type: "RingOp", cx: 1, r: 2, thickness: 3 },
		]);
	});

	it("builds mirror and ellipse AST nodes", () => {
		const { ast } = parse(`sprite s 4x4 { ellipse 2,2 3,1 ${W} mirror h }`);
		expect(ast?.sprites[0].ops).toMatchObject([
			{ type: "EllipseOp", cx: 2, cy: 2, rx: 3, ry: 1 },
			{ type: "MirrorOp", axis: "h" },
		]);
	});
});
