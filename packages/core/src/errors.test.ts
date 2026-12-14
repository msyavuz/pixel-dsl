import { describe, expect, it } from "vitest";
import { parse } from "./index.js";

const LEAK =
	/-->|<--|offset|\b(RBrace|LBrace|Integer|Dimensions|HexColor|Identifier)\b/;

const cases: Record<string, string> = {
	negative: "sprite a 4x4 { pixel -1,2 k }",
	negativeY: "sprite a 4x4 { pixel 1,-2 k }",
	badchars: "sprite a 4x4 { @ fill k $ }",
	unknownOp: "sprite a 4x4 { circl 3,3 2 k }",
	unknownOp2: "sprite a 4x4 { box 1,1 k }",
	eofBody: "sprite a 4x4 { fill k",
	missingBraceBeforeSprite: "sprite a 4x4 { fill k\nsprite b 4x4 { fill k }",
	rectMissingPart: "sprite a 4x4 { rect 1,1 2 k }",
	badSize: "sprite a 8 { fill k }",
	paletteMissingHex: "palette p { black k }",
	badFlip: "sprite a 4x4 { flip 3 }",
	strayRBrace: "}",
};

function run(src: string) {
	return parse(src).errors.map(({ code, message, hint, loc }) => ({
		code,
		message,
		hint,
		loc,
	}));
}

describe("diagnostic messages", () => {
	it.each(Object.entries(cases))("%s", (_name, src) => {
		expect(run(src)).toMatchSnapshot();
	});

	it("never leaks chevrotain internals and always has a hint", () => {
		for (const src of Object.values(cases)) {
			const errs = run(src);
			expect(errs.length).toBeGreaterThan(0);
			for (const e of errs) {
				expect(e.message).not.toMatch(LEAK);
				expect(e.hint).toBeTruthy();
				expect(e.hint).not.toMatch(LEAK);
			}
		}
	});

	it("reports every lex error", () => {
		const errs = run(cases.badchars);
		expect(errs.filter((e) => e.code === "lex.unknown_char")).toHaveLength(2);
	});

	it("reports errors in separate sprites", () => {
		const errs = run(
			"sprite a 4x4 { rect 1,1 2 k }\nsprite b 4x4 { pixel 1 k }",
		);
		expect(new Set(errs.map((e) => e.loc.line))).toEqual(new Set([1, 2]));
	});
});
