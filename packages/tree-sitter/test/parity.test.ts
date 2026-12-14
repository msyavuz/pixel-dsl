import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "@pixel-dsl/core";
import { afterAll, describe, expect, it } from "vitest";
import { CASES } from "./parity-cases.js";

const pkgDir = join(import.meta.dirname, "..");
const bin = join(pkgDir, "node_modules/.bin/tree-sitter");
const tmp = mkdtempSync(join(tmpdir(), "pix-ts-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function tsParse(src: string, name = "case.pix"): string {
	const file = join(tmp, name);
	writeFileSync(file, src);
	try {
		return execFileSync(bin, ["parse", file], {
			cwd: pkgDir,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		});
	} catch (e) {
		return (e as { stdout?: string }).stdout ?? "";
	}
}

const tsRejects = (tree: string) => /ERROR|MISSING/.test(tree);

function tsCounts(tree: string) {
	const n = (re: RegExp) => (tree.match(re) ?? []).length;
	return {
		palettes: n(/\(palette_decl/g),
		entries: n(/\(palette_entry/g),
		sprites: n(/\(sprite_decl/g),
		ops: n(/\((fill|rect|pixel|line|circle|flip)_op/g),
		cells: n(/\(cell/g),
	};
}

function coreCounts(src: string) {
	const { ast } = parse(src);
	return {
		palettes: ast?.palettes.length ?? 0,
		entries: ast?.palettes.reduce((a, p) => a + p.entries.length, 0) ?? 0,
		sprites: ast?.sprites.length ?? 0,
		ops: ast?.sprites.reduce((a, s) => a + s.ops.length, 0) ?? 0,
		cells: ast?.sprites.reduce((a, s) => a + s.cells.length, 0) ?? 0,
	};
}

const rows: string[] = [];

describe("core / tree-sitter parity", () => {
	it("has at least 30 cases", () => {
		expect(CASES.length).toBeGreaterThanOrEqual(30);
	});

	for (const c of CASES) {
		it(c.name, () => {
			const { errors } = parse(c.src);
			const core = errors.length === 0 ? "accept" : "reject";
			const tree = tsParse(c.src);
			const ts = tsRejects(tree) ? "reject" : "accept";
			const mark = core === ts ? "" : " **DIVERGES**";
			rows.push(`| ${c.name} | ${core} | ${ts}${mark} | ${c.note ?? ""} |`);
			expect({ core, ts }).toEqual({ core: c.core, ts: c.ts });
			if (core === "accept" && ts === "accept") {
				expect(tsCounts(tree)).toEqual(coreCounts(c.src));
			}
		});
	}

	afterAll(() => {
		console.log(
			`| case | core | tree-sitter | note |\n|---|---|---|---|\n${rows.join("\n")}`,
		);
	});
});

describe("CRLF", () => {
	it("tree-sitter comment token swallows the \\r (core excludes it)", () => {
		const tree = tsParse("sprite s 1x1 { . // c\r\n}\r\n", "crlf.pix");
		expect(tree).toMatch(/\(comment \[0, 17\] - \[0, 22\]\)/);
	});
});

describe("tree-sitter corpus", () => {
	it("passes `tree-sitter test`", () => {
		execFileSync(bin, ["test"], { cwd: pkgDir, stdio: "pipe" });
	});
});

describe("highlights coverage", () => {
	const src = `palette nes { black k #000000 }
sprite hero 2x2 palette=nes {
	// c
	k . / #fff
	fill k
	rect 0,0 1,1 k
	circle 1,1 1 k
	flip h
}
`;

	function captures(): Map<string, string[]> {
		const file = join(tmp, "hl.pix");
		writeFileSync(file, src);
		const out = execFileSync(bin, ["query", "queries/highlights.scm", file], {
			cwd: pkgDir,
			encoding: "utf8",
		});
		const byText = new Map<string, string[]>();
		for (const m of out.matchAll(
			/capture: \d+ - ([\w.]+), start: .*?text: `([^`]*)`/g,
		)) {
			const list = byText.get(m[2]) ?? [];
			list.push(m[1]);
			byText.set(m[2], list);
		}
		return byText;
	}

	it("captures every token kind except punctuation brackets and commas", () => {
		const got = captures();
		const has = (text: string, cap: string) =>
			expect(got.get(text) ?? [], text).toContain(cap);
		for (const kw of ["palette", "sprite", "fill", "rect", "circle", "flip"])
			has(kw, "keyword");
		has("=", "operator");
		has("/", "punctuation.delimiter");
		has("#000000", "string.special");
		has("2x2", "number");
		has(".", "constant.builtin");
		has("// c", "comment");
		has("k", "constant");
		has("h", "constant.builtin");
		for (const t of ["{", "}", ","])
			expect(got.has(t), `${t} is uncaptured today`).toBe(false);
	});
});
