import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Program, SpriteOp } from "./ast.js";
import { parse } from "./index.js";
import { RenderError, render, renderPixels } from "./render.js";
import {
	coord,
	opValue,
	program,
	programWithOps,
	RUNS,
	SEED,
	spriteOp,
} from "./test/arbitraries.js";

const cfg = { numRuns: RUNS, seed: SEED };
const loc = { line: 1, col: 1 };

function timedParse(src: string) {
	const t = performance.now();
	const res = parse(src);
	const ms = performance.now() - t;
	expect(ms).toBeLessThan(2000);
	expect(Array.isArray(res.errors)).toBe(true);
	expect("ast" in res).toBe(true);
}

describe("parse never throws", () => {
	it("arbitrary strings", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.string({ maxLength: 500 }),
					fc.string({ unit: "binary", maxLength: 500 }),
					fc.string({ unit: "grapheme", maxLength: 500 }),
				),
				(s) => {
					timedParse(s);
				},
			),
			cfg,
		);
	});

	it("token soup", () => {
		const tok = fc.constantFrom(
			"palette",
			"sprite",
			"fill",
			"rect",
			"line",
			"circle",
			"flip",
			"pixel",
			"{",
			"}",
			"(",
			")",
			"[",
			"]",
			"#fff",
			"#12345",
			"12",
			"-3",
			"=",
			",",
			":",
			"\n",
			" ",
			"//",
			"x",
			"_",
		);
		fc.assert(
			fc.property(fc.array(tok, { maxLength: 80 }), (toks) => {
				timedParse(toks.join(" "));
			}),
			cfg,
		);
	});

	it.each([
		["deep braces", "{".repeat(50_000)],
		["deep mixed", "{[(".repeat(20_000)],
		["deep nested sprite", `sprite a 1x1 ${"{".repeat(10_000)}`],
		["100k letters", "a".repeat(100_000)],
		["100k random-ish", "sprite 8x8 { fill #fff }\n".repeat(4_000)],
		["100k hash", "#".repeat(100_000)],
		["100k nul/binary", "\u0000￿\ud800".repeat(33_000)],
	])("%s", (_name, src) => {
		timedParse(src);
	});
});

describe("render only throws RenderError", () => {
	it("random programs", () => {
		fc.assert(
			fc.property(program(true), (p) => {
				try {
					const bytes = render(p);
					expect(bytes).toBeInstanceOf(Uint8Array);
					expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
				} catch (e) {
					expect(e).toBeInstanceOf(RenderError);
					const d = (e as RenderError).diagnostic;
					expect(typeof d.code).toBe("string");
					expect(d.loc).toBeDefined();
				}
			}),
			cfg,
		);
	});

	it("valid programs render", () => {
		fc.assert(
			fc.property(program(false), (p) => {
				expect(render(p)).toBeInstanceOf(Uint8Array);
			}),
			cfg,
		);
	});

	it("bad flip axis is a RenderError", () => {
		fc.assert(
			fc.property(
				programWithOps(
					fc.array(
						spriteOp(
							false,
							fc.string().filter((a) => a !== "h" && a !== "v"),
						),
						{ minLength: 1, maxLength: 4 },
					),
				),
				(p) => {
					try {
						render(p);
					} catch (e) {
						expect(e).toBeInstanceOf(RenderError);
					}
				},
			),
			cfg,
		);
	});
});

const ops = fc.array(spriteOp(false, fc.constant("h")), { maxLength: 6 });
const nonFlip = ops.map((o) => o.filter((x) => x.type !== "FlipOp"));

function flip(axis: string): SpriteOp {
	return { type: "FlipOp", axis, loc };
}

function withExtra(p: Program, extra: SpriteOp[]): Program {
	const s = p.sprites[0];
	return { ...p, sprites: [{ ...s, ops: [...s.ops, ...extra] }] };
}

describe("flip involution", () => {
	for (const axis of ["h", "v"]) {
		it(`flip ${axis}; flip ${axis} is a no-op`, () => {
			fc.assert(
				fc.property(
					programWithOps(nonFlip.filter((o) => o.length > 0)),
					(p) => {
						const a = renderPixels(p);
						const b = renderPixels(withExtra(p, [flip(axis), flip(axis)]));
						expect(b.data).toEqual(a.data);
					},
				),
				cfg,
			);
		});
	}
});

function painted(p: Program) {
	const { data } = renderPixels(p);
	return [...data];
}

const blank = (p: Program, op: SpriteOp, w: number, h: number): Program => ({
	...p,
	sprites: [{ ...p.sprites[0], width: w, height: h, ops: [op] }],
});

const geom = fc.record({
	x0: coord,
	y0: coord,
	x1: coord,
	y1: coord,
	w: fc.integer({ min: 1, max: 64 }),
	h: fc.integer({ min: 1, max: 64 }),
	v: opValue(false),
});

const base = fc.sample(programWithOps(fc.constant([])), {
	seed: SEED,
	numRuns: 1,
})[0];

describe("geometry invariants", () => {
	// fast-check minimal repro (seed 20260101): Bresenham breaks ties by
	// direction, so a line and its reverse paint different pixels.
	it.fails("line(a,b) == line(b,a) (finding: asymmetric tie-break)", () => {
		const mk = (a: number, b: number, c: number, d: number) =>
			painted(
				blank(
					base,
					{
						type: "LineOp",
						x0: a,
						y0: b,
						x1: c,
						y1: d,
						value: { type: "HexValue", hex: "#000000", loc },
						loc,
					},
					14,
					2,
				),
			);
		expect(mk(0, 2, 52, 0)).toEqual(mk(52, 0, 0, 2));
	});

	it.fails("line(a,b) == line(b,a) (property; fails, see finding)", () => {
		fc.assert(
			fc.property(geom, ({ x0, y0, x1, y1, w, h, v }) => {
				const mk = (a: number, b: number, c: number, d: number) =>
					painted(
						blank(
							base,
							{ type: "LineOp", x0: a, y0: b, x1: c, y1: d, value: v, loc },
							w,
							h,
						),
					);
				expect(mk(x1, y1, x0, y0)).toEqual(mk(x0, y0, x1, y1));
			}),
			cfg,
		);
	});

	it("rect corner order is irrelevant", () => {
		fc.assert(
			fc.property(geom, ({ x0, y0, x1, y1, w, h, v }) => {
				const mk = (a: number, b: number, c: number, d: number) =>
					painted(
						blank(
							base,
							{ type: "RectOp", x0: a, y0: b, x1: c, y1: d, value: v, loc },
							w,
							h,
						),
					);
				const ref = mk(x0, y0, x1, y1);
				expect(mk(x1, y0, x0, y1)).toEqual(ref);
				expect(mk(x0, y1, x1, y0)).toEqual(ref);
				expect(mk(x1, y1, x0, y0)).toEqual(ref);
			}),
			cfg,
		);
	});
});

describe("determinism", () => {
	it("render twice gives identical bytes", () => {
		fc.assert(
			fc.property(program(true), (p) => {
				const run = () => {
					try {
						return { ok: render(p) };
					} catch (e) {
						return { err: (e as Error).message };
					}
				};
				expect(run()).toEqual(run());
			}),
			cfg,
		);
	});
});

// AST round-trip (print(parse(x))) is not covered: no AST printer exists.
