import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Black-box tests against dist/index.js (run `pnpm -r build` first).
// `it.fails` marks behaviour that is wrong today; flip to `it` when fixed.
// Findings are numbered F1..Fn and mirrored in the PR description.

const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const PKG_DIR = fileURLToPath(new URL("..", import.meta.url));
const PKG = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8")) as {
	version: string;
};
const README = readFileSync(join(PKG_DIR, "README.md"), "utf8");

// F0: chevrotain calls Object.groupBy (Node >= 21) at startup, so the CLI
// dies with a TypeError on Node 20 although no `engines` field says so.
const SUPPORTED = typeof Object.groupBy === "function";

const PAL = "palette p { a a #000000 }\n";
const ONE = `${PAL}sprite x 1x1 palette=p { fill a }\n`;
const sized = (w: number, h: number) =>
	`${PAL}sprite x ${w}x${h} palette=p { fill a }\n`;
const TWO = `${PAL}sprite x 1x1 palette=p { fill a }\nsprite y 2x3 palette=p { fill a }\n`;
const DIAG = /^(\S.*):\d+:\d+: (error|warning)\[[\w.]+\]: .+$/;
const HINT = /^ {2}hint: .+$/;
const IS_ROOT = process.getuid?.() === 0;

interface Result {
	code: number | null;
	stdout: string;
	stderr: string;
}

let dir: string;
let children: ChildProcess[] = [];

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pixel-cli-e2e-"));
});

afterEach(() => {
	for (const c of children) c.kill("SIGKILL");
	children = [];
	rmSync(dir, { recursive: true, force: true });
});

function run(args: string[], env: Record<string, string> = {}): Result {
	const r = spawnSync(process.execPath, [BIN, ...args], {
		cwd: dir,
		env: { ...process.env, HOME: dir, USERPROFILE: dir, ...env },
		encoding: "utf8",
	});
	return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

const write = (name: string, content: string) => {
	const p = join(dir, name);
	writeFileSync(p, content);
	return p;
};
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const png = (name: string) => readFileSync(join(dir, name));
const dims = (b: Buffer) => ({
	w: b.readUInt32BE(16),
	h: b.readUInt32BE(20),
});
const hasStack = (s: string) =>
	/^\s+at .+\(|node:internal|^Node\.js v/m.test(s);

function expectCleanDiagnostics(stderr: string) {
	const lines = stderr.trimEnd().split("\n");
	expect(lines.length).toBeGreaterThan(0);
	for (const l of lines) expect(DIAG.test(l) || HINT.test(l), l).toBe(true);
}

async function waitFor(pred: () => boolean, ms = 8000): Promise<void> {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (pred()) return;
		await new Promise((r) => setTimeout(r, 25));
	}
	throw new Error("waitFor timed out");
}

interface Watcher {
	child: ChildProcess;
	err: () => string;
	exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

function watch(args: string[]): Watcher {
	const child = spawn(process.execPath, [BIN, ...args], {
		cwd: dir,
		env: { ...process.env, HOME: dir },
	});
	children.push(child);
	let err = "";
	child.stderr?.on("data", (d) => {
		err += d;
	});
	const exit = new Promise<{
		code: number | null;
		signal: NodeJS.Signals | null;
	}>((res) => child.on("exit", (code, signal) => res({ code, signal })));
	return { child, err: () => err, exit };
}

const alive = (w: Watcher) => w.child.exitCode === null && !w.child.signalCode;
const widthIs = (name: string, w: number) => () => {
	try {
		return dims(png(name)).w === w;
	} catch {
		return false;
	}
};

describe.skipIf(!SUPPORTED)("pixel-dsl CLI (e2e)", () => {
	beforeEach(() => {
		expect(existsSync(BIN), "run `pnpm -r build` first").toBe(true);
	});

	describe("build", () => {
		it("writes a PNG, exit 0, silent", () => {
			write("a.pix", ONE);
			const r = run(["build", "a.pix", "-o", "a.png"]);
			expect(r).toEqual({ code: 0, stdout: "", stderr: "" });
			const b = png("a.png");
			expect(b.subarray(0, 8)).toEqual(
				Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
			);
			expect(dims(b)).toEqual({ w: 1, h: 1 });
		});

		it("--scale multiplies dimensions", () => {
			write("a.pix", sized(2, 3));
			expect(run(["build", "a.pix", "-o", "a.png", "-s", "4"]).code).toBe(0);
			expect(dims(png("a.png"))).toEqual({ w: 8, h: 12 });
		});

		// F4: writeFileSync fails with ENOENT; expected: mkdir -p the parent.
		it.fails("creates a missing output directory", () => {
			write("a.pix", ONE);
			const r = run(["build", "a.pix", "-o", "out/deep/a.png"]);
			expect(r.code).toBe(0);
			expect(existsSync(join(dir, "out/deep/a.png"))).toBe(true);
		});

		// F3: raw Node exception + stack trace instead of a pixel-dsl message.
		it.fails("output path being a directory is a clean error, exit 1", () => {
			write("a.pix", ONE);
			mkdirSync(join(dir, "o"));
			const r = run(["build", "a.pix", "-o", "o"]);
			expect(r.code).toBe(1);
			expect(hasStack(r.stderr)).toBe(false);
		});

		it("output path being a directory exits 1 (with a stack trace today)", () => {
			write("a.pix", ONE);
			mkdirSync(join(dir, "o"));
			const r = run(["build", "a.pix", "-o", "o"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("EISDIR");
		});

		// F3
		it.fails("missing input is a clean error, exit 1", () => {
			const r = run(["build", "nope.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(hasStack(r.stderr)).toBe(false);
		});

		it("missing input exits 1 (ENOENT stack trace today)", () => {
			const r = run(["build", "nope.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("ENOENT");
			expect(existsSync(join(dir, "a.png"))).toBe(false);
		});

		// F3
		it.skipIf(IS_ROOT).fails("unreadable input is a clean error", () => {
			const p = write("a.pix", ONE);
			chmodSync(p, 0o000);
			const r = run(["build", "a.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(hasStack(r.stderr)).toBe(false);
		});

		it.skipIf(IS_ROOT)("unreadable input exits 1 (EACCES today)", () => {
			const p = write("a.pix", ONE);
			chmodSync(p, 0o000);
			const r = run(["build", "a.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("EACCES");
		});

		it("empty input is a diagnostic, exit 1", () => {
			write("e.pix", "");
			const r = run(["build", "e.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("e.pix:1:1: error[render.no_sprites]");
			expectCleanDiagnostics(r.stderr);
		});

		it("a failed build leaves no output file", () => {
			write("b.pix", "palette {");
			run(["build", "b.pix", "-o", "a.png"]);
			expect(existsSync(join(dir, "a.png"))).toBe(false);
		});
	});

	describe("exit codes", () => {
		it("compile error exits 1", () => {
			write("b.pix", "palette {");
			expect(run(["build", "b.pix", "-o", "a.png"]).code).toBe(1);
		});

		it.each(["0", "abc", "-1"])("--scale %s exits 2", (v) => {
			write("a.pix", ONE);
			const r = run(["build", "a.pix", "-o", "a.png", "--scale", v]);
			expect(r.code).toBe(2);
			expect(r.stderr).toMatch(/^error: --scale must be a positive integer/);
		});

		// F2: parseInt("1.5") === 1 and parseInt("2x") === 2.
		it.fails.each(["1.5", "2x", "3e0", "1_0"])("--scale %s exits 2", (v) => {
			write("a.pix", ONE);
			expect(run(["build", "a.pix", "-o", "a.png", "--scale", v]).code).toBe(2);
		});

		// F1: README says "2 = Bad CLI flag"; commander's own errors exit 1.
		it.fails("missing -o exits 2", () => {
			write("a.pix", ONE);
			expect(run(["build", "a.pix"]).code).toBe(2);
		});
		it.fails("unknown flag exits 2", () => {
			write("a.pix", ONE);
			expect(run(["build", "a.pix", "-o", "a.png", "--bogus"]).code).toBe(2);
		});
		it.fails("unknown subcommand exits 2", () => {
			expect(run(["bogus"]).code).toBe(2);
		});
		it.fails("no args exits 2", () => {
			expect(run([]).code).toBe(2);
		});
		it.fails("missing <input> exits 2", () => {
			expect(run(["build", "-o", "a.png"]).code).toBe(2);
		});

		it("usage errors are plain `error:` lines on stderr, stdout empty", () => {
			for (const args of [
				["bogus"],
				["build", "x.pix"],
				["build", "--bogus"],
			]) {
				const r = run(args);
				expect(r.stdout).toBe("");
				expect(r.stderr).toMatch(/^error: /);
				expect(hasStack(r.stderr)).toBe(false);
			}
		});

		it("no args prints usage to stderr and exits non-zero", () => {
			const r = run([]);
			expect(r.code).not.toBe(0);
			expect(r.stderr).toContain("Usage: pixel-dsl");
		});

		it("unknown skill target exits 2 (install and print)", () => {
			expect(run(["skill", "install", "nope"]).code).toBe(2);
			expect(run(["skill", "print", "nope"]).code).toBe(2);
		});
	});

	describe("diagnostic format", () => {
		it("matches <file>:<line>:<col>: <severity>[<code>]: <message>, nothing else", () => {
			write("b.pix", "palette {");
			const r = run(["build", "b.pix", "-o", "a.png"]);
			expect(r.stdout).toBe("");
			expectCleanDiagnostics(r.stderr);
			expect(r.stderr).toMatch(/^b\.pix:1:\d+: error\[parse\./);
		});

		it("hint goes on its own indented line", () => {
			write("m.pix", TWO);
			const r = run(["build", "m.pix", "-o", "a.png", "--sprite", "zz"]);
			expect(r.stderr).toBe(
				"m.pix:1:1: error[render.unknown_sprite]: Sprite `zz` not found.\n  hint: Available sprites: x, y.\n",
			);
		});

		it("prints the path exactly as given (relative stays relative)", () => {
			write("b.pix", "palette {");
			mkdirSync(join(dir, "sub"));
			write("sub/b.pix", "palette {");
			expect(run(["build", "./sub/b.pix", "-o", "a.png"]).stderr).toMatch(
				/^\.\/sub\/b\.pix:/,
			);
			const abs = join(dir, "b.pix");
			expect(
				run(["build", abs, "-o", "a.png"]).stderr.startsWith(`${abs}:`),
			).toBe(true);
		});

		it("reports only the first error even when a file has several", () => {
			write(
				"m.pix",
				`${PAL}sprite x 2x2 palette=p {\n  pixel 0,0 b\n  pixel 1,1 c\n  rect 0,0 9,9 z\n}\n`,
			);
			const r = run(["build", "m.pix", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(r.stderr.match(/error\[/g)).toHaveLength(1);
			expectCleanDiagnostics(r.stderr);

			write("p.pix", "palette {\nsprite x\nbogus\n");
			const p = run(["build", "p.pix", "-o", "a.png"]);
			expect(p.stderr.match(/error\[/g)).toHaveLength(1);
		});
	});

	describe("--sprite", () => {
		it("unknown name exits 1 with a hint listing the sprites", () => {
			write("m.pix", TWO);
			const r = run(["build", "m.pix", "-o", "a.png", "--sprite", "zz"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("render.unknown_sprite");
			expect(r.stderr).toContain("Available sprites: x, y.");
		});

		it("selects the named sprite; default is the first", () => {
			write("m.pix", TWO);
			run(["build", "m.pix", "-o", "d.png"]);
			run(["build", "m.pix", "-o", "y.png", "--sprite", "y"]);
			expect(dims(png("d.png"))).toEqual({ w: 1, h: 1 });
			expect(dims(png("y.png"))).toEqual({ w: 2, h: 3 });
		});

		it("single-sprite file: right name works, wrong name errors", () => {
			write("a.pix", ONE);
			expect(run(["build", "a.pix", "-o", "a.png", "--sprite", "x"]).code).toBe(
				0,
			);
			const r = run(["build", "a.pix", "-o", "b.png", "--sprite", "nope"]);
			expect(r.code).toBe(1);
			expect(existsSync(join(dir, "b.png"))).toBe(false);
		});
	});

	describe("stdin / stdout", () => {
		// F8
		it.todo("reads source from stdin when input is `-`");
		it.todo("writes the PNG to stdout when output is `-`");

		it("`-` input is treated as a file name today", () => {
			const r = run(["build", "-", "-o", "a.png"]);
			expect(r.code).toBe(1);
			expect(r.stderr).toContain("ENOENT");
		});

		// F8: `-o -` silently creates a file literally named "-".
		it.fails("`-o -` does not create a file named '-'", () => {
			write("a.pix", ONE);
			run(["build", "a.pix", "-o", "-"]);
			expect(existsSync(join(dir, "-"))).toBe(false);
		});
	});

	describe("--version / --help", () => {
		it("--version prints package.json version, exit 0", () => {
			const r = run(["--version"]);
			expect(r).toEqual({ code: 0, stdout: `${PKG.version}\n`, stderr: "" });
		});

		it("--help lists subcommands, exit 0", () => {
			const r = run(["--help"]);
			expect(r.code).toBe(0);
			expect(r.stdout).toMatch(/^Usage: pixel-dsl/);
			expect(r.stdout).toMatch(/\bbuild\b/);
			expect(r.stdout).toMatch(/\bskill\b/);
		});

		it("build --help lists every flag, exit 0", () => {
			const r = run(["build", "--help"]);
			expect(r.code).toBe(0);
			for (const f of [
				"-o, --output",
				"-s, --scale",
				"--sprite",
				"-w, --watch",
			])
				expect(r.stdout).toContain(f);
		});

		it("README option table and `build --help` agree", () => {
			const section = README.split("### Options")[1].split("###")[0];
			const rows = [...section.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]);
			expect(rows.length).toBe(4);
			const help = run(["build", "--help"]).stdout;
			for (const row of rows) {
				for (const flag of row.match(/--?[\w-]+/g) ?? []) {
					expect(help, flag).toContain(flag);
				}
			}
			const helpFlags = [...help.matchAll(/^ {2}(-\w, )?(--[\w-]+)/gm)]
				.map((m) => m[2])
				.filter((f) => f !== "--help");
			for (const f of helpFlags) expect(rows.join(" "), f).toContain(f);
		});

		it("README exit-code table lists 0, 1 and 2 only", () => {
			const section = README.split("### Exit codes")[1].split("###")[0];
			const codes = [...section.matchAll(/^\| `(\d)`/gm)].map((m) => m[1]);
			expect(codes).toEqual(["0", "1", "2"]);
		});
	});

	describe("--watch", () => {
		it("rebuilds on change; a broken edit prints a diagnostic and keeps watching", async () => {
			write("w.pix", sized(1, 1));
			const w = watch(["build", "w.pix", "-o", "w.png", "--watch"]);
			await waitFor(() => w.err().includes("watching w.pix"));
			expect(w.err()).toContain("pixel-dsl: wrote w.png");
			expect(dims(png("w.png")).w).toBe(1);

			writeFileSync(join(dir, "w.pix"), sized(2, 1));
			await waitFor(widthIs("w.png", 2));

			writeFileSync(join(dir, "w.pix"), "palette {");
			await waitFor(() => /w\.pix:1:\d+: error\[parse\./.test(w.err()));
			expect(alive(w)).toBe(true);
			expect(dims(png("w.png")).w).toBe(2);

			writeFileSync(join(dir, "w.pix"), sized(5, 1));
			await waitFor(widthIs("w.png", 5));
			expect(alive(w)).toBe(true);
		});

		it("diagnostics from watch mode follow the standard format", async () => {
			write("w.pix", "palette {");
			const w = watch(["build", "w.pix", "-o", "w.png", "-w"]);
			await waitFor(() => w.err().includes("watching"));
			const lines = w
				.err()
				.trimEnd()
				.split("\n")
				.filter((l) => !l.startsWith("pixel-dsl: "));
			for (const l of lines) expect(DIAG.test(l) || HINT.test(l), l).toBe(true);
			expect(existsSync(join(dir, "w.png"))).toBe(false);
		});

		// F5: no SIGINT handler, so the process dies by signal (shell: 130).
		it.fails("SIGINT exits cleanly with code 0", async () => {
			write("w.pix", ONE);
			const w = watch(["build", "w.pix", "-o", "w.png", "-w"]);
			await waitFor(() => w.err().includes("watching"));
			w.child.kill("SIGINT");
			const { code, signal } = await w.exit;
			expect(signal).toBeNull();
			expect(code).toBe(0);
		});

		it("SIGINT terminates the process", async () => {
			write("w.pix", ONE);
			const w = watch(["build", "w.pix", "-o", "w.png", "-w"]);
			await waitFor(() => w.err().includes("watching"));
			w.child.kill("SIGINT");
			const { code, signal } = await w.exit;
			expect(code === 0 || signal === "SIGINT").toBe(true);
		});

		// F6: fs.watch(file) is bound to the old inode; editors that save via
		// write-temp + rename-over (vim, many IDEs) are not picked up.
		it.fails("rebuilds after atomic rename-over saves", async () => {
			write("w.pix", sized(1, 1));
			const w = watch(["build", "w.pix", "-o", "w.png", "-w"]);
			await waitFor(() => w.err().includes("watching"));
			for (const width of [2, 3, 4]) {
				writeFileSync(join(dir, "w.tmp"), sized(width, 1));
				renameSync(join(dir, "w.tmp"), join(dir, "w.pix"));
				await waitFor(widthIs("w.png", width), 3000);
			}
		});

		// F7: rebuild() catches the ENOENT, then fs.watch throws uncaught.
		it.fails("missing input is a clean error, exit 1", async () => {
			const w = watch(["build", "nope.pix", "-o", "w.png", "-w"]);
			const { code } = await w.exit;
			expect(code).toBe(1);
			expect(hasStack(w.err())).toBe(false);
		});

		it("missing input exits non-zero today (uncaught watch error)", async () => {
			const w = watch(["build", "nope.pix", "-o", "w.png", "-w"]);
			const { code } = await w.exit;
			expect(code).not.toBe(0);
			expect(w.err()).toContain("ENOENT");
		});
	});

	describe("skill", () => {
		const claudeFile = () => join(dir, ".claude/skills/pixel-dsl/SKILL.md");
		const agentsFile = () => join(dir, ".codex/AGENTS.md");
		const BEGIN = "<!-- BEGIN pixel-dsl skill";
		const END = "<!-- END pixel-dsl skill -->";
		const count = (s: string, needle: string) => s.split(needle).length - 1;

		it("fresh install writes ~/.claude/skills/pixel-dsl/SKILL.md, exit 0", () => {
			const r = run(["skill", "install"]);
			expect(r.code).toBe(0);
			expect(r.stdout).toContain("created Claude Code skill");
			expect(existsSync(claudeFile())).toBe(true);
		});

		it("`skill print` equals the installed claude file", () => {
			run(["skill", "install"]);
			const p = run(["skill", "print"]);
			expect(p.code).toBe(0);
			expect(p.stdout).toBe(readFileSync(claudeFile(), "utf8"));
			expect(run(["skill", "print", "claude"]).stdout).toBe(p.stdout);
		});

		// F9: README/ticket: refuse to overwrite. It prints a message but exits 0.
		it.fails("re-install without --force exits non-zero", () => {
			run(["skill", "install"]);
			expect(run(["skill", "install"]).code).not.toBe(0);
		});

		it("re-install without --force leaves the file untouched and says so", () => {
			run(["skill", "install"]);
			writeFileSync(claudeFile(), "custom");
			const r = run(["skill", "install"]);
			expect(r.stderr).toContain("already installed");
			expect(r.stderr).toContain("--force");
			expect(readFileSync(claudeFile(), "utf8")).toBe("custom");
		});

		it("--force overwrites, exit 0", () => {
			run(["skill", "install"]);
			writeFileSync(claudeFile(), "custom");
			expect(run(["skill", "install", "--force"]).code).toBe(0);
			expect(readFileSync(claudeFile(), "utf8")).toBe(
				run(["skill", "print"]).stdout,
			);
		});

		it("--dir installs under <dir>/pixel-dsl/SKILL.md", () => {
			const r = run(["skill", "install", "--dir", "custom"]);
			expect(r.code).toBe(0);
			expect(existsSync(join(dir, "custom/pixel-dsl/SKILL.md"))).toBe(true);
			expect(existsSync(claudeFile())).toBe(false);
		});

		it("agents: default dest is ~/.codex/AGENTS.md; --dir . uses cwd", () => {
			expect(run(["skill", "install", "agents"]).code).toBe(0);
			expect(existsSync(agentsFile())).toBe(true);
			expect(run(["skill", "install", "agents", "--dir", "."]).code).toBe(0);
			expect(existsSync(join(dir, "AGENTS.md"))).toBe(true);
		});

		it("agents: second run is byte-identical and reports `updated`", () => {
			const first = run(["skill", "install", "agents"]);
			expect(first.stdout).toContain("created AGENTS.md skill");
			const a = read(".codex/AGENTS.md");
			const second = run(["skill", "install", "agents"]);
			expect(second.code).toBe(0);
			expect(second.stdout).toContain("updated AGENTS.md skill");
			expect(read(".codex/AGENTS.md")).toBe(a);
			expect(count(a, BEGIN)).toBe(1);
			expect(count(a, END)).toBe(1);
		});

		it("agents: existing unrelated content is preserved, block appended once", () => {
			const mine = "# My rules\n\n- be nice\n";
			write("AGENTS.md", mine);
			run(["skill", "install", "agents", "--dir", "."]);
			run(["skill", "install", "agents", "--dir", "."]);
			const out = read("AGENTS.md");
			expect(out.startsWith(mine)).toBe(true);
			expect(count(out, BEGIN)).toBe(1);
			expect(count(out, END)).toBe(1);
		});

		it("agents: text before and after the block survives an update", () => {
			run(["skill", "install", "agents", "--dir", "."]);
			write("AGENTS.md", `top\n\n${read("AGENTS.md")}\nbottom\n`);
			run(["skill", "install", "agents", "--dir", "."]);
			const out = read("AGENTS.md");
			expect(out.startsWith("top\n\n")).toBe(true);
			expect(out.endsWith("\nbottom\n")).toBe(true);
			expect(count(out, BEGIN)).toBe(1);
		});

		it("agents: `skill print agents` is the block body (no markers, no frontmatter)", () => {
			run(["skill", "install", "agents"]);
			const printed = run(["skill", "print", "agents"]).stdout;
			expect(read(".codex/AGENTS.md")).toContain(printed.trimEnd());
			expect(printed).not.toContain(BEGIN);
			expect(printed.startsWith("---")).toBe(false);
			expect(printed).not.toBe(read(".codex/AGENTS.md"));
		});

		// F10: begin marker without end marker => everything after it is replaced.
		it.fails("agents: orphan BEGIN marker does not destroy user content", () => {
			write(
				"AGENTS.md",
				`${BEGIN} (managed by \`pixel-dsl skill install\`) -->\nstale\n\nuser notes below\n`,
			);
			run(["skill", "install", "agents", "--dir", "."]);
			expect(read("AGENTS.md")).toContain("user notes below");
		});
	});
});

describe("node version guard", () => {
	// F0
	it.skipIf(SUPPORTED).fails("CLI starts on this Node version", () => {
		const r = spawnSync(process.execPath, [BIN, "--version"], {
			encoding: "utf8",
		});
		expect(r.status).toBe(0);
	});
});
