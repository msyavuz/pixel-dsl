// Verifies that every ```pix block and `pixel-dsl build` command in the docs works.
// Run after `pnpm -r build`: pnpm check:docs
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, RenderError, render } from "../packages/core/dist/index.js";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const cli = join(root, "packages/cli/dist/index.js");

function listMd(dir: string): string[] {
	const abs = join(root, dir);
	if (!existsSync(abs)) return [];
	return readdirSync(abs)
		.filter((f) => f.endsWith(".md"))
		.map((f) => join(dir, f));
}

const FILES = [
	"README.md",
	"docs/index.md",
	...listMd("docs/guide"),
	...listMd("docs/examples"),
	...readdirSync(join(root, "packages"))
		.map((p) => `packages/${p}/README.md`)
		.filter((p) => existsSync(join(root, p))),
	"packages/cli/skill/pixel-dsl/SKILL.md",
];

/**
 * Known doc/behaviour mismatches (see docs/audit-findings.md). A block matching
 * `file` + `contains` is allowed to fail; if it starts passing the entry is
 * stale and the script fails, so the list cannot rot.
 */
interface Known {
	id: string;
	file: string;
	contains: string;
	reason: string;
}
const KNOWN: Known[] = [
	{
		id: "F10",
		file: "docs/examples/index.md",
		contains: "sprite jolly 16x12 palette=flag {\n  fill k",
		reason: "snippet uses palette `flag` that the page never declares",
	},
];

interface Block {
	file: string;
	line: number;
	lang: string;
	body: string;
}

function extract(file: string): Block[] {
	const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);
	const blocks: Block[] = [];
	for (let i = 0; i < lines.length; i++) {
		const open = lines[i].match(/^(\s*)(`{3,})\s*([\w-]*)/);
		if (!open) continue;
		const [, indent, fence, lang] = open;
		const body: string[] = [];
		let j = i + 1;
		for (; j < lines.length; j++) {
			const t = lines[j].trimStart();
			if (t.startsWith(fence) && t.slice(fence.length).trim() === "") break;
			body.push(
				lines[j].startsWith(indent) ? lines[j].slice(indent.length) : lines[j],
			);
		}
		blocks.push({ file, line: i + 1, lang, body: body.join("\n") });
		i = j;
	}
	return blocks;
}

function skipReason(prev: string | undefined): string | undefined {
	if (prev && /^<!--\s*check-docs:\s*skip/.test(prev.trim())) {
		return prev.replace(/^.*skip\s*/, "").replace(/\s*-->.*$/, "");
	}
}

function declaredPalettes(src: string): Map<string, string> {
	const out = new Map<string, string>();
	for (const m of src.matchAll(/^palette\s+(\w+)\s*\{[\s\S]*?^\}/gm)) {
		out.set(m[1], m[0]);
	}
	return out;
}

function spriteNames(src: string): string[] {
	return [...src.matchAll(/^\s*sprite\s+(\w+)/gm)].map((m) => m[1]);
}

/** Returns an error message, or undefined when the block compiles and renders. */
function checkPix(
	src: string,
	priorPalettes: Map<string, string>,
): string | undefined {
	let code = src;
	if (!/^\s*sprite\s/m.test(code) && !/^\s*palette\s/m.test(code)) {
		code = `sprite fragment 16x16 {\n${code}\n}`;
	}
	// A doc page often declares a palette once and reuses it in later blocks.
	const own = declaredPalettes(code);
	const prefix = [...priorPalettes]
		.filter(([n]) => !own.has(n))
		.map(([, v]) => v)
		.join("\n");
	if (prefix) code = `${prefix}\n${code}`;

	const { ast, errors } = parse(code);
	if (!ast || errors.length > 0) {
		return (
			errors
				.map((e) => `${e.loc.line}:${e.loc.col} [${e.code}] ${e.message}`)
				.join("; ") || "parse failed"
		);
	}
	const names = spriteNames(code);
	if (names.length === 0) return undefined;
	for (const name of names) {
		try {
			render(ast, { spriteName: name });
		} catch (e) {
			if (e instanceof RenderError) {
				const d = e.diagnostic;
				return `sprite ${name}: ${d.loc.line}:${d.loc.col} [${d.code}] ${d.message}`;
			}
			throw e;
		}
	}
}

function makeFixtureDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "check-docs-"));
	for (const d of ["packages/core/fixtures", "examples"]) {
		for (const f of readdirSync(join(root, d))) {
			if (f.endsWith(".pix")) copyFileSync(join(root, d, f), join(dir, f));
		}
	}
	copyFileSync(
		join(root, "packages/core/fixtures/hero-8x8.pix"),
		join(dir, "hero.pix"),
	);
	writeFileSync(
		join(dir, "sheet.pix"),
		"palette p { black k #000000 }\nsprite hero 2x2 palette=p { fill k }\nsprite enemy 2x2 palette=p { fill k }\n",
	);
	copyFileSync(
		join(root, "packages/core/fixtures/hero-8x8.pix"),
		join(dir, "sprite.pix"),
	);
	writeFileSync(
		join(dir, "ring.pix"),
		"sprite ring 16x16 {\n  circle 8,8 7 #2a9d8f\n  circle 8,8 4 .\n}\n",
	);
	return dir;
}

function checkBash(
	body: string,
	dir: string,
): { ran: number; errors: string[]; skipped: string[] } {
	const res = { ran: 0, errors: [] as string[], skipped: [] as string[] };
	// join `\` continuations
	for (const raw of body.replace(/\\\n/g, " ").split("\n")) {
		const line = raw.replace(/\s+#.*$/, "").trim();
		if (!line.startsWith("pixel-dsl build")) continue;
		if (/<[^>]+>/.test(line)) {
			res.skipped.push(`${line} (placeholder)`);
			continue;
		}
		if (/(^|\s)(-w|--watch)(\s|$)/.test(line)) {
			res.skipped.push(`${line} (--watch never exits)`);
			continue;
		}
		const args = line
			.slice("pixel-dsl".length)
			.trim()
			.split(/\s+/)
			.map((a) => a.replace(/^\/tmp\//, ""));
		const r = spawnSync("node", [cli, ...args], { cwd: dir, encoding: "utf8" });
		res.ran++;
		if (r.status !== 0)
			res.errors.push(
				`\`${line}\` exited ${r.status}: ${(r.stderr || r.stdout).trim()}`,
			);
	}
	return res;
}

let failures = 0;
let known = 0;
let ok = 0;
let skipped = 0;
const usedKnown = new Set<Known>();
const dir = makeFixtureDir();

function report(b: Block, err: string) {
	const k = KNOWN.find((x) => x.file === b.file && b.body.includes(x.contains));
	const where = `${b.file}:${b.line}`;
	if (k) {
		usedKnown.add(k);
		known++;
		console.log(`known  ${where} [${k.id}] ${k.reason}`);
	} else {
		failures++;
		console.log(`FAIL   ${where}\n       ${err.replace(/\n/g, "\n       ")}`);
	}
}

try {
	for (const file of FILES) {
		const lines = readFileSync(join(root, file), "utf8").split(/\r?\n/);
		const priorPalettes = new Map<string, string>();
		for (const b of extract(file)) {
			const reason = skipReason(lines[b.line - 2]);
			if (b.lang === "pix") {
				if (reason !== undefined) {
					skipped++;
					console.log(`skip   ${b.file}:${b.line} ${reason}`);
					continue;
				}
				const err = checkPix(b.body, priorPalettes);
				if (err) {
					report(b, err);
					continue;
				}
				for (const [n, v] of declaredPalettes(b.body)) priorPalettes.set(n, v);
				ok++;
			} else if (b.lang === "bash" || b.lang === "sh") {
				if (reason !== undefined) {
					skipped++;
					continue;
				}
				const r = checkBash(b.body, dir);
				for (const s of r.skipped) {
					skipped++;
					console.log(`skip   ${b.file}:${b.line} ${s}`);
				}
				for (const e of r.errors) report(b, e);
				ok += r.ran - r.errors.length;
			}
		}
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}

for (const k of KNOWN) {
	if (!usedKnown.has(k)) {
		failures++;
		console.log(
			`FAIL   stale KNOWN entry [${k.id}] ${k.file}: block now passes or is gone; remove it`,
		);
	}
}

console.log(
	`\n${ok} ok, ${known} known, ${skipped} skipped, ${failures} failed (${FILES.length} files)`,
);
process.exit(failures > 0 ? 1 : 0);
