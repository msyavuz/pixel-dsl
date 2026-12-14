import { describe, expect, it } from "vitest";
import { CompletionItemKind, DiagnosticSeverity } from "vscode-languageserver";
import {
	computeCompletions,
	computeDiagnostics,
	computeHover,
} from "./features.js";

describe("computeDiagnostics", () => {
	it("returns no diagnostics for valid source", () => {
		const text = "palette p { black k #000 } sprite s 1x1 palette=p { k }";
		expect(computeDiagnostics(text)).toEqual([]);
	});

	it("reports a parse error with a range", () => {
		const diags = computeDiagnostics("palette p {");
		expect(diags.length).toBeGreaterThan(0);
		expect(diags[0].code).toBe("parse.unexpected");
		expect(diags[0].severity).toBe(DiagnosticSeverity.Error);
		expect(diags[0].range.start.line).toBe(0);
	});

	it("reports a semantic error for an unknown palette short (via render)", () => {
		const text = "palette p { black k #000 } sprite s 1x1 palette=p { z }";
		const diags = computeDiagnostics(text);
		expect(diags.some((d) => d.code === "render.unknown_palette_ref")).toBe(
			true,
		);
	});

	it("reports a bad flip axis", () => {
		const diags = computeDiagnostics("sprite s 2x2 { fill . flip z }");
		expect(diags.some((d) => d.code === "render.bad_axis")).toBe(true);
	});
});

describe("computeHover", () => {
	it("returns keyword docs when hovering an op keyword", () => {
		// `fill` starts at column 15 in this line.
		const text = "sprite x 2x2 { fill k }";
		const hover = computeHover(text, { line: 0, character: 16 });
		expect(hover).not.toBeNull();
		const value = (hover?.contents as { value: string }).value;
		expect(value).toContain("fill");
	});

	it("returns null over a non-keyword", () => {
		const text = "sprite x 2x2 { fill k }";
		// column 20 is the palette short `k`, not a keyword.
		expect(computeHover(text, { line: 0, character: 20 })).toBeNull();
	});
});

describe("computeCompletions", () => {
	it("offers op keywords including flip", () => {
		const items = computeCompletions("", { line: 0, character: 0 });
		const flip = items.find((i) => i.label === "flip");
		expect(flip).toBeDefined();
		expect(flip?.kind).toBe(CompletionItemKind.Keyword);
	});

	it("offers palette shorts declared in the document", () => {
		const text = "palette nes { black k #000  white w #fff }";
		const items = computeCompletions(text, { line: 0, character: 0 });
		const short = items.find(
			(i) => i.label === "w" && i.kind === CompletionItemKind.Color,
		);
		expect(short).toBeDefined();
		expect(short?.detail).toContain("white");
	});
});

describe("parity findings: diagnostics", () => {
	const summarize = (text: string) =>
		computeDiagnostics(text).map((d) => [
			d.code,
			d.range.start.line,
			d.range.start.character,
			d.range.end.character,
		]);

	it("reports every parse/lex error, not only the first", () => {
		const text =
			"palette p { a b #zz  c d #12 } sprite s 2x2 { fill . flip z }";
		expect(summarize(text)).toEqual([
			["lex.unknown_char", 0, 16, 19],
			["lex.unknown_char", 0, 25, 28],
			["parse.unexpected", 0, 17, 19],
		]);
	});

	it("skips render diagnostics entirely when there is a parse error", () => {
		const codes = computeDiagnostics("sprite s 1x1 { flip z ").map(
			(d) => d.code,
		);
		expect(codes.every((c) => c?.toString().startsWith("parse"))).toBe(true);
		expect(codes).not.toContain("render.bad_axis");
	});

	it("range at EOF is one character past the end of the line", () => {
		expect(summarize("palette p {")).toEqual([["parse.unexpected", 0, 10, 11]]);
	});

	it("render errors cover only the `sprite` keyword, not the declaration", () => {
		expect(summarize("sprite s 2x2 { . . . }")).toEqual([
			["render.cell_count_mismatch", 0, 0, 6],
		]);
		expect(summarize("sprite s 2x2 palette=q { . . / . . }")).toEqual([
			["render.unknown_palette", 0, 0, 6],
		]);
	});

	it("bad flip axis range covers `flip`, not the axis", () => {
		expect(summarize("sprite s 1x1 {\n flip z\n}")).toEqual([
			["render.bad_axis", 1, 1, 5],
		]);
	});

	it("handles CRLF line endings", () => {
		expect(summarize("sprite s 1x1 {\r\n flip z\r\n}")).toEqual([
			["render.bad_axis", 1, 1, 5],
		]);
		expect(
			computeDiagnostics("palette p {}\r\nsprite s 1x1 { .\r\n}\r\n"),
		).toEqual([]);
	});

	it("widens to the next whitespace-delimited run, over-extending past the token", () => {
		const diags = computeDiagnostics(
			"palette p { black k #000 }\nsprite s 1x1 palette=p { k,",
		);
		expect(diags[0].range.start.character).toBe(26);
		expect(diags[0].range.end.character - diags[0].range.start.character).toBe(
			1,
		);
	});
});

describe("parity findings: hover and completion", () => {
	const doc = "palette p { black k #000 } sprite s 1x1 palette=p { k }";

	it("hover on a palette short shows nothing (no color)", () => {
		expect(computeHover(doc, { line: 0, character: 52 })).toBeNull();
		expect(computeHover(doc, { line: 0, character: 19 })).toBeNull();
	});

	it("hover on a palette name in palette=NAME shows nothing", () => {
		expect(computeHover(doc, { line: 0, character: 48 })).toBeNull();
	});

	it("hover on an identifier that merely contains a keyword is null", () => {
		const text = "palette p { fillr x #000 }";
		expect(computeHover(text, { line: 0, character: 14 })).toBeNull();
	});

	it("completion is not filtered by position: keywords and shorts everywhere", () => {
		const inside = computeCompletions(doc, { line: 0, character: 52 });
		const outside = computeCompletions(doc, { line: 0, character: 0 });
		expect(inside.map((i) => i.label)).toEqual(outside.map((i) => i.label));
		expect(inside.some((i) => i.label === "k")).toBe(true);
	});

	it("completion loses palette shorts when the document has a parse error", () => {
		const clean = computeCompletions(doc, { line: 0, character: 0 });
		expect(
			clean.filter((i) => i.kind === CompletionItemKind.Color),
		).toHaveLength(1);
		const broken = computeCompletions(`${doc.slice(0, -2)}`, {
			line: 0,
			character: 0,
		});
		expect(
			broken.filter((i) => i.kind === CompletionItemKind.Color),
		).toHaveLength(0);
		expect(
			broken.filter((i) => i.kind === CompletionItemKind.Keyword),
		).toHaveLength(8);
	});
});
