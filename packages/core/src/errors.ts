import type { ILexingError, IRecognitionException, IToken } from "chevrotain";
import { OP_KEYWORDS } from "./tokens.js";

export type Severity = "error" | "warning";

export interface Diagnostic {
	code: string;
	severity: Severity;
	message: string;
	loc: { line: number; col: number };
	hint?: string;
}

const COLOR = "a color (#hex, palette short, or .)";
const OPS_LIST = OP_KEYWORDS.map((k) => `\`${k}\``).join(", ");

export const TOKEN_LABELS: Record<string, string> = {
	RBrace: "`}`",
	LBrace: "`{`",
	Comma: "`,`",
	Equals: "`=`",
	Integer: "an integer",
	Dimensions: "a WxH size",
	HexColor: COLOR,
	Dot: COLOR,
	Identifier: "a name",
	Palette: "`palette`",
	Sprite: "`sprite`",
	Slash: "`/`",
	EOF: "end of input",
};

export function lexingErrorToDiagnostic(
	err: ILexingError,
	source: string,
): Diagnostic {
	const ch = source[err.offset] ?? "?";
	let hint: string;
	if (ch === "-") {
		hint = "Negative coordinates are not supported; use 0..W-1 and 0..H-1.";
	} else {
		hint =
			"Remove it or check for a typo; the only punctuation allowed is `{ } = , .`";
	}
	return {
		code: "lex.unknown_char",
		severity: "error",
		message: `Unexpected character \`${ch}\`.`,
		loc: { line: err.line ?? 1, col: err.column ?? 1 },
		hint,
	};
}

const MISSING_BRACE =
	"Add the closing `}`; every `sprite` and `palette` body must end with one.";

interface Expectation {
	expected: string;
	hint: string;
	closing?: boolean;
}

function expectation(
	err: IRecognitionException,
	tokens: IToken[],
	idx: number,
): Expectation {
	const rule = err.context?.ruleStack?.[err.context.ruleStack.length - 1];
	const prev = tokens[idx - 1]?.tokenType.name;
	const prev2 = tokens[idx - 2]?.tokenType.name;
	switch (rule) {
		case "coord":
			return {
				expected: prev === "Integer" ? "`,`" : "an integer",
				hint: "Coordinates are written `x,y` with no spaces; `rect` and `line` take two of them (from and to).",
			};
		case "opValue":
			return {
				expected: COLOR,
				hint: "Every op ends with a color: a palette short name, `#hex`, or `.`.",
			};
		case "circleOp":
			return {
				expected: "an integer",
				hint: "`circle` is written `circle cx,cy radius color`.",
			};
		case "flipOp":
			return {
				expected: "a name",
				hint: "Use `flip h` (left-right) or `flip v` (top-bottom).",
			};
		case "paletteEntry":
			return prev === "Identifier" && prev2 === "Identifier"
				? {
						expected: "a hex color (#rrggbb)",
						hint: "Palette entries are `longname short #hex`, e.g. `black k #000000`.",
					}
				: {
						expected: "a name",
						hint: "Palette entries are `longname short #hex`, e.g. `black k #000000`.",
					};
		case "paletteDecl":
			if (prev === "Palette")
				return { expected: "a name", hint: "Write `palette name { ... }`." };
			if (prev === "Identifier" && prev2 === "Palette")
				return { expected: "`{`", hint: "Write `palette name { ... }`." };
			return {
				expected: "`}` or another palette entry",
				hint: MISSING_BRACE,
				closing: true,
			};
		case "spriteDecl": {
			let i = idx - 1;
			while (i >= 0 && !["Sprite", "LBrace"].includes(tokens[i].tokenType.name))
				i--;
			if (i >= 0 && tokens[i].tokenType.name === "LBrace") {
				return {
					expected: "`}` or another shape op",
					hint: `${MISSING_BRACE} Ops are ${OPS_LIST}.`,
					closing: true,
				};
			}
			const hdr = "Write `sprite name WxH` or `sprite name WxH palette=name`.";
			if (prev === "Sprite") return { expected: "a name", hint: hdr };
			if (prev === "Dimensions")
				return { expected: "`{` or `palette=`", hint: hdr };
			if (prev === "Palette") return { expected: "`=`", hint: hdr };
			if (prev === "Equals") return { expected: "a name", hint: hdr };
			if (prev2 === "Equals") return { expected: "`{`", hint: hdr };
			return {
				expected: "a WxH size",
				hint: "Sizes are written WxH, e.g. `16x16`.",
			};
		}
		default:
			return {
				expected: "`sprite` or `palette`",
				hint: "Only `palette` and `sprite` declarations are allowed at the top level; check for an extra `}`.",
			};
	}
}

export function parsingErrorToDiagnostic(
	err: IRecognitionException,
	fallback?: IToken,
	tokens: IToken[] = [],
): Diagnostic {
	// EOF tokens carry NaN positions; fall back to the last real token from the lex stream.
	const tok = Number.isFinite(err.token.startLine)
		? err.token
		: (fallback ?? err.token);
	const loc = {
		line: Number.isFinite(tok.startLine) ? (tok.startLine as number) : 1,
		col: Number.isFinite(tok.startColumn) ? (tok.startColumn as number) : 1,
	};

	const isEof = err.token.tokenType.name === "EOF";
	const found = isEof ? "end of input" : `\`${err.token.image}\``;
	let idx = tokens.indexOf(err.token);
	if (idx < 0) idx = tokens.length;
	const prev = tokens[idx - 1];
	const exp = expectation(err, tokens, idx);

	const inBodyRule =
		err.context?.ruleStack?.[err.context.ruleStack.length - 1] === "spriteDecl";
	if (
		!isEof &&
		inBodyRule &&
		exp.closing &&
		prev?.tokenType.name === "Identifier" &&
		err.token.tokenType.name === "Integer"
	) {
		return {
			code: "parse.unknown_op",
			severity: "error",
			message: `Unknown op \`${prev.image}\`.`,
			loc: {
				line: prev.startLine ?? loc.line,
				col: prev.startColumn ?? loc.col,
			},
			hint: `Valid ops are ${OPS_LIST}.`,
		};
	}

	const message = `Unexpected ${found}; expected ${exp.expected}.`;
	if (isEof) {
		return {
			code: "parse.unexpected_eof",
			severity: "error",
			message,
			loc,
			hint: exp.closing ? MISSING_BRACE : exp.hint,
		};
	}
	const startsDecl = ["Sprite", "Palette"].includes(err.token.tokenType.name);
	return {
		code: "parse.unexpected_token",
		severity: "error",
		message,
		loc,
		hint:
			exp.closing && startsDecl
				? `${MISSING_BRACE} A new declaration started before the previous one was closed.`
				: exp.hint,
	};
}
