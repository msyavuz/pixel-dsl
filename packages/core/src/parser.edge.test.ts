import { describe, expect, it } from "vitest";
import { parse, RenderError, render, renderPixels } from "./index.js";

const PAL = "palette p { black k #000 white w #fff }\n";

function ast(src: string) {
	const r = parse(src);
	if (!r.ast) throw new Error(`parse failed: ${JSON.stringify(r.errors)}`);
	return r.ast;
}

function renderError(src: string, opts = {}) {
	try {
		renderPixels(ast(src), opts);
	} catch (e) {
		if (e instanceof RenderError) return e.diagnostic;
		throw e;
	}
	return null;
}

describe("negative integers", () => {
	// BUG: `-` is lexed as unknown_char with no hint; the parse then continues
	// with the stripped digits and produces a rect at 1,1..3,3 (ast non-null).
	it.fails("rect with negative coords is supported or rejected with a hint", () => {
		const r = parse(`${PAL}sprite s 4x4 palette=p { rect -1,-1 3,3 k }`);
		const first = r.errors[0];
		if (r.errors.length === 0) {
			const rect = r.ast?.sprites[0].ops[0];
			expect(rect).toMatchObject({ x0: -1, y0: -1, x1: 3, y1: 3 });
		} else {
			expect(first.hint ?? "").toMatch(/negative|non-negative/i);
		}
	});

	// BUG: same lex error, and the lexer drops `-` so `circle 2,2 -1 k` parses as radius 1.
	it.fails("circle with negative radius is not silently turned into a positive one", () => {
		const r = parse(`${PAL}sprite s 4x4 palette=p { circle 2,2 -1 k }`);
		expect(r.errors.length === 0 || r.ast === null).toBe(true);
	});

	it("negative coord lex error points at the `-` (1-based)", () => {
		const r = parse(`${PAL}sprite s 4x4 palette=p { rect -1,0 3,3 k }`);
		expect(r.errors[0].loc).toEqual({ line: 2, col: 31 });
	});
});

describe("palette shorts that collide with keywords", () => {
	for (const kw of [
		"fill",
		"rect",
		"pixel",
		"line",
		"circle",
		"flip",
		"sprite",
		"palette",
	]) {
		// BUG: keyword tokens beat Identifier, so the entry is a parse error.
		it.fails(`palette short named \`${kw}\` is accepted`, () => {
			const r = parse(`palette p { name ${kw} #000 }`);
			expect(r.errors).toEqual([]);
		});
	}

	it("shorts named `h` and `v` work in cells", () => {
		const src =
			"palette p { a h #000 b v #fff }\nsprite s 2x1 palette=p { h v }";
		const img = renderPixels(ast(src));
		expect([...img.data]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
	});

	// BUG: a keyword-named short can't be used in a cell grid either, and the error has no hint.
	it.fails("keyword used as a cell yields a hint explaining it is reserved", () => {
		const r = parse("sprite s 1x1 { line }");
		expect(r.errors[0]?.hint ?? "").toMatch(/reserved|keyword/i);
	});

	it("`line l #fff` parses as a line op with identifier colour", () => {
		const op = ast(`${PAL}sprite s 4x4 palette=p { line 0,0 3,3 k }`).sprites[0]
			.ops[0];
		expect(op.type).toBe("LineOp");
	});
});

describe("dimensions", () => {
	it("8x8 lexes as Dimensions", () => {
		const s = ast("sprite s 8x8 { fill #000 }").sprites[0];
		expect([s.width, s.height]).toEqual([8, 8]);
	});

	it("`x8` is an identifier usable as a palette short", () => {
		const src = "palette p { name x8 #fff }\nsprite s 1x1 palette=p { x8 }";
		expect(renderPixels(ast(src)).data[3]).toBe(255);
	});

	for (const dims of ["8 x 8", "8X8", "8x"]) {
		// BUG: generic "Expecting Dimensions but found '8'" with no hint about the NxM form.
		it.fails(`malformed dimensions \`${dims}\` get a hint naming the WxH form`, () => {
			const r = parse(`sprite s ${dims} { }`);
			expect(r.errors[0]?.hint ?? "").toMatch(/\dx\d|WxH|<w>x<h>/i);
		});
	}

	it("malformed dimensions point at the first token after the name", () => {
		const r = parse("sprite s 8 x 8 { }");
		expect(r.errors[0].loc).toEqual({ line: 1, col: 10 });
	});

	// BUG: 0x0 is accepted and renders an empty image.
	it.fails("0x0 sprite is rejected with a diagnostic", () => {
		const r = parse("sprite s 0x0 { }");
		expect(
			r.errors.length > 0 || renderError("sprite s 0x0 { }") !== null,
		).toBe(true);
	});

	// BUG: no upper bound; 99999x99999 throws a raw RangeError("Invalid array length") from renderPixels.
	it.fails("huge dimensions fail with a RenderError, not a raw RangeError", () => {
		const program = ast("sprite s 99999x99999 { fill #000 }");
		expect(() => renderPixels(program)).toThrow(RenderError);
	});

	// BUG: 1x100000 renders (400KB buffer) with no size limit or warning.
	it.fails("very tall sprite 1x100000 hits a size limit", () => {
		expect(renderError("sprite s 1x100000 { fill #000 }")).not.toBeNull();
	});
});

describe("hex colours", () => {
	it("uppercase hex is accepted", () => {
		const img = renderPixels(ast("sprite s 1x1 { #ABCDEF }"));
		expect([...img.data]).toEqual([0xab, 0xcd, 0xef, 255]);
	});

	// BUG: lexes as #12345678 + `9`; the parse error blames `9` and has no hint.
	it.fails("#123456789 gets a hint about hex length", () => {
		const r = parse("sprite s 1x1 { #123456789 }");
		expect(r.errors[0]?.hint ?? "").toMatch(/3, 4, 6, or 8|hex/i);
	});

	for (const hex of ["#abcde", "#abcdefa"]) {
		it(`${hex} is rejected at render with render.invalid_hex at the token`, () => {
			const d = renderError(`sprite s 1x1 { ${hex} }`);
			expect(d?.code).toBe("render.invalid_hex");
			expect(d?.loc).toEqual({ line: 1, col: 16 });
		});

		// BUG: no hint, unlike palette.invalid_hex which says "exactly 3, 4, 6, or 8".
		it.fails(`${hex} diagnostic carries the length hint`, () => {
			expect(renderError(`sprite s 1x1 { ${hex} }`)?.hint ?? "").toMatch(
				/3, 4, 6, or 8/,
			);
		});
	}

	// BUG: `#abcdefg` lexes as `#abcdef` + identifier `g` (two cells); the error is a cell-count mismatch at the sprite.
	it.fails("#abcdefg reports an error at the stray `g`", () => {
		const d =
			parse("sprite s 1x1 { #abcdefg }").errors[0] ??
			renderError("sprite s 1x1 { #abcdefg }");
		expect(d?.loc).toEqual({ line: 1, col: 22 });
	});

	// BUG: lone `#` is lex.unknown_char with no hint, and parse() still returns a non-null ast.
	it.fails("lone # gets a hint about hex colours", () => {
		const r = parse("sprite s 1x1 { # }");
		expect(r.errors[0].loc).toEqual({ line: 1, col: 16 });
		expect(r.errors[0].hint ?? "").toMatch(/hex/i);
	});
});

describe("structure and whitespace", () => {
	it("empty file parses to an empty program", () => {
		const r = parse("");
		expect(r.errors).toEqual([]);
		expect(r.ast).toMatchObject({ palettes: [], sprites: [] });
	});

	it("comments-only file parses to an empty program", () => {
		const r = parse("// a\n// b\n");
		expect(r.errors).toEqual([]);
		expect(r.ast?.sprites).toEqual([]);
	});

	it("rendering an empty program gives render.no_sprites", () => {
		expect(renderError("")?.code).toBe("render.no_sprites");
	});

	it("CRLF line endings parse", () => {
		const src =
			"palette p {\r\n black k #000\r\n}\r\nsprite s 1x1 palette=p {\r\n k\r\n}\r\n";
		expect(parse(src).errors).toEqual([]);
	});

	it("CRLF: error line numbers count each CRLF once", () => {
		const r = parse("sprite s 1x1 {\r\n#fff\r\n}\r\n}");
		expect(r.errors[0].loc).toEqual({ line: 4, col: 1 });
	});

	it("tabs act as whitespace", () => {
		expect(parse("sprite\ts\t1x1\t{\t#fff\t}").errors).toEqual([]);
	});

	it("tabs count as one column", () => {
		const r = parse("\t\t}");
		expect(r.errors[0].loc).toEqual({ line: 1, col: 3 });
	});

	it("leading BOM is ignored", () => {
		expect(parse("﻿sprite s 1x1 { #fff }").errors).toEqual([]);
	});

	it("stray } at top level points at the brace", () => {
		const r = parse("sprite s 1x1 { #fff }\n}");
		expect(r.ast).toBeNull();
		expect(r.errors[0].loc).toEqual({ line: 2, col: 1 });
	});

	it("missing } reports an error", () => {
		const r = parse("sprite s 1x1 {\n k");
		expect(r.ast).toBeNull();
		expect(r.errors.length).toBeGreaterThan(0);
	});

	// BUG: EOF errors fall back to the last token's start (2:2) instead of its end / EOF (2:3).
	it.fails("unterminated brace points past the last token", () => {
		const r = parse("sprite s 1x1 {\n k");
		expect(r.errors[0].loc).toEqual({ line: 2, col: 3 });
	});

	// BUG: no hint on parse errors.
	it.fails("unterminated brace has a hint mentioning `}`", () => {
		expect(parse("sprite s 1x1 {\n k").errors[0]?.hint ?? "").toMatch(/\}/);
	});

	it("unterminated palette block is a parse error", () => {
		expect(parse("palette p {\n black k #000").ast).toBeNull();
	});

	it("palette declared after the sprite that uses it still resolves", () => {
		const src = `sprite s 1x1 palette=p { k }\n${PAL}`;
		expect([...renderPixels(ast(src)).data]).toEqual([0, 0, 0, 255]);
	});
});

describe("sprite bodies", () => {
	// BUG: no diagnostic for duplicate sprite names; both are kept and the first wins on render.
	it.fails("duplicate sprite names are diagnosed", () => {
		const r = parse("sprite a 1x1 { #fff }\nsprite a 1x1 { #000 }");
		const render = r.ast
			? renderError("sprite a 1x1 { #fff }\nsprite a 1x1 { #000 }")
			: null;
		expect(r.errors.length > 0 || render !== null).toBe(true);
	});

	it("duplicate palette names are diagnosed at render", () => {
		expect(renderError(`${PAL}${PAL}sprite s 1x1 palette=p { k }`)?.code).toBe(
			"palette.duplicate_palette",
		);
	});

	it("duplicate palette shorts are diagnosed at render", () => {
		const src = "palette p { a k #000 b k #fff }\nsprite s 1x1 palette=p { k }";
		expect(renderError(src)?.code).toBe("palette.duplicate_short");
	});

	// BUG: with several palettes and no palette=, pickPalette silently takes the first (both ternary branches are identical).
	it.fails("ambiguous palette choice is diagnosed", () => {
		const src =
			"palette a { x k #000 }\npalette b { x k #fff }\nsprite s 1x1 { k }";
		expect(renderError(src)).not.toBeNull();
	});

	it("unknown palette= is diagnosed with the sprite location", () => {
		const d = renderError("sprite s 1x1 palette=zz { #fff }");
		expect(d?.code).toBe("render.unknown_palette");
		expect(d?.loc).toEqual({ line: 1, col: 1 });
	});

	// BUG: `blit` lexes as a cell identifier; parse fails at the following `0` with "Expecting RBrace" and no hint.
	it.fails("unknown op `blit` gets a hint listing the valid ops", () => {
		const r = parse(`${PAL}sprite s 2x1 palette=p { blit 0,0 k }`);
		expect(r.errors[0]?.hint ?? "").toMatch(/fill|rect/);
	});

	// BUG: `fil k` is two cells, so the failure is a cell-count mismatch at the sprite, not at `fil`.
	it.fails("misspelled op `fil` is reported at the offending token", () => {
		const src = `${PAL}sprite s 2x2 palette=p { fil k }`;
		const d = parse(src).errors[0] ?? renderError(src);
		expect(d?.loc).toEqual({ line: 2, col: 31 });
	});

	// BUG: mixed grid + ops is only caught by renderPixels, not parse().
	it.fails("mixed cell grid and ops is reported by parse()", () => {
		const r = parse(`${PAL}sprite s 2x1 palette=p { k k fill k }`);
		expect(r.errors.length).toBeGreaterThan(0);
	});

	it("mixed cell grid and ops is rejected at render with a hint", () => {
		const d = renderError(`${PAL}sprite s 2x1 palette=p { k k fill k }`);
		expect(d?.code).toBe("render.mixed_body");
		expect(d?.hint).toBeDefined();
	});

	it("sprite with zero cells and nonzero size gives cell_count_mismatch", () => {
		expect(renderError("sprite s 1x1 { }")?.code).toBe(
			"render.cell_count_mismatch",
		);
	});

	it("`/` row separators are cosmetic: extra leading ones are ignored", () => {
		const src = `${PAL}sprite s 2x1 palette=p { / / k k }`;
		expect(renderPixels(ast(src)).width).toBe(2);
	});

	// BUG: `/` is never validated against the width; the cell-count error doesn't mention rows.
	it.fails("uneven rows (`k k / k` in 2x2) report a row-width hint", () => {
		const d = renderError(`${PAL}sprite s 2x2 palette=p { k k / k }`);
		expect(d?.hint ?? "").toMatch(/row/i);
	});

	// BUG: `flip x` parses and only fails at render.
	it.fails("invalid flip axis is reported by parse()", () => {
		const r = parse(`${PAL}sprite s 2x2 palette=p { fill k flip x }`);
		expect(r.errors.length).toBeGreaterThan(0);
	});

	it("invalid flip axis at render points at the axis with a hint", () => {
		const d = renderError(`${PAL}sprite s 2x2 palette=p { fill k flip x }`);
		expect(d?.code).toBe("render.bad_axis");
		expect(d?.loc).toEqual({ line: 2, col: 33 });
		expect(d?.hint).toBeDefined();
	});
});

describe("diagnostic quality", () => {
	it("parse errors are 1-based and point at the offending token", () => {
		const r = parse("sprite s 1x1 {\n  #fff\n  )\n}");
		expect(r.errors[0].loc.line).toBeGreaterThanOrEqual(1);
		expect(r.errors[0].loc).toEqual({ line: 3, col: 3 });
	});

	it("lex errors on a later line report the right line and column", () => {
		const r = parse("\n\n  sprite s 1x1 { $ }");
		expect(r.errors[0].loc).toEqual({ line: 3, col: 18 });
	});

	// BUG: every parser error is `parse.unexpected` regardless of cause.
	it.fails("parse errors use distinct codes by cause", () => {
		const codes = new Set(
			["sprite s { }", "sprite s 1x1 {", "palette p { a }"].map(
				(s) => parse(s).errors[0]?.code,
			),
		);
		expect(codes.size).toBeGreaterThan(1);
	});

	// BUG: lex.unknown_char has no hint.
	it.fails("lex errors carry a hint", () => {
		expect(parse("sprite s 1x1 { @ }").errors[0]?.hint).toBeDefined();
	});

	// BUG: lex errors are non-fatal; parse() returns a non-null ast alongside them, so callers that only check `ast` use a corrupted program.
	it.fails("a lex error yields a null ast", () => {
		expect(parse("sprite s 1x1 { @ }").ast).toBeNull();
	});

	it("render() produces a PNG for a valid sprite", () => {
		const png = render(ast("sprite s 2x2 { fill #fff }"));
		expect(png[0]).toBe(0x89);
	});

	// BUG: 0x0 reaches the PNG encoder; expected a diagnostic before that.
	it.fails("render() of 0x0 throws RenderError", () => {
		expect(() => render(ast("sprite s 0x0 { }"))).toThrow(RenderError);
	});
});
