import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../test/helpers.js";
import { format, parse } from "./index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const EXAMPLES = join(ROOT, "examples");

function fmt(src: string): string {
	const { text, errors } = format(src);
	expect(errors).toEqual([]);
	return text as string;
}

function stripLoc(v: unknown): unknown {
	return JSON.parse(JSON.stringify(v, (k, x) => (k === "loc" ? undefined : x)));
}

describe("format", () => {
	it("formats to canonical layout (golden)", () => {
		const src = `palette p{black k #000
 white   ww #fff}
sprite s 3x2 palette=p{k w k / w k w}
sprite o 4x4 palette=p{fill k
rect 1,1  2,2 w}`;
		expect(fmt(src)).toBe(`palette p {
  black k  #000
  white ww #fff
}

sprite s 3x2 palette=p {
  k w k
  w k w
}

sprite o 4x4 palette=p {
  fill k
  rect 1,1 2,2 w
}
`);
	});

	it("re-wraps grids to W cells per line, with or without /", () => {
		const a = fmt("sprite s 3x2 {\n a b c d\n e f }");
		const b = fmt("sprite s 3x2 {\n a b c / d e f / }");
		expect(a).toBe("sprite s 3x2 {\n  a b c\n  d e f\n}\n");
		expect(b).toBe(a);
	});

	it("preserves comments (own-line, trailing, in palette and sprite)", () => {
		const src = `// header
// second

palette p { // after brace
  // before entry
  black k #000 // trailing entry
  white w #fff
} // after close

// about s
sprite s 2x2 palette=p {
  k w // row one
  // between rows
  w k
  // last
}
`;
		const out = fmt(src);
		expect(out).toBe(`// header
// second

palette p { // after brace
  // before entry
  black k #000 // trailing entry
  white w #fff
} // after close

// about s
sprite s 2x2 palette=p {
  k w // row one
  // between rows
  w k
  // last
}
`);
		expect(fmt(out)).toBe(out);
	});

	it("keeps comments between ops and a comment-only file", () => {
		expect(fmt("sprite s 2x2 { fill k // a\n// b\npixel 0,0 w }")).toBe(
			"sprite s 2x2 {\n  fill k // a\n  // b\n  pixel 0,0 w\n}\n",
		);
		expect(fmt("// only\n")).toBe("// only\n");
		expect(fmt("")).toBe("");
	});

	it("returns errors and no text on parse failure", () => {
		const r = format("palette nes {");
		expect(r.text).toBeUndefined();
		expect(r.errors.length).toBeGreaterThan(0);
	});

	const files = [
		...readdirSync(EXAMPLES)
			.filter((f) => f.endsWith(".pix"))
			.map((f) => readFileSync(join(EXAMPLES, f), "utf8")),
		...["check-2x2.pix", "hero-8x8.pix", "palette-only.pix"].map(loadFixture),
	];

	it("is idempotent and round-trips the AST for all examples and fixtures", () => {
		expect(files.length).toBeGreaterThan(10);
		for (const src of files) {
			const once = fmt(src);
			expect(fmt(once)).toBe(once);
			expect(stripLoc(parse(once).ast)).toEqual(stripLoc(parse(src).ast));
		}
	});
});
