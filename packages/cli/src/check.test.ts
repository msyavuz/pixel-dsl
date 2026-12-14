import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = join(
	dirname(fileURLToPath(import.meta.url)),
	"..",
	"dist",
	"index.js",
);
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const GOOD = "sprite a 1x1 { #ff0000 }";
const THREE =
	"sprite a 1x1 { #ff0000 }\nsprite b 1x1 { #00ff00 }\nsprite c 1x1 { #0000ff }\n";
const BAD_PARSE = "palette nes {";
const BAD_RENDER =
	"sprite a 1x1 { #ff0000 }\nsprite b 1x1 palette=missing { x }\n";
const KEYS = ["code", "col", "file", "hint", "line", "message", "severity"];

let tmp: string;

function run(args: string[]) {
	const r = spawnSync(process.execPath, [CLI, ...args], {
		cwd: tmp,
		encoding: "utf8",
	});
	return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

function write(name: string, content: string) {
	writeFileSync(join(tmp, name), content);
}

beforeEach(() => {
	tmp = mkdtempSync(join(tmpdir(), "pixel-dsl-check-"));
});

afterEach(() => {
	rmSync(tmp, { recursive: true, force: true });
});

describe("check", () => {
	it("is silent and writes nothing for a valid file", () => {
		write("a.pix", GOOD);
		const r = run(["check", "a.pix"]);
		expect(r.code).toBe(0);
		expect(r.stdout).toBe("");
		expect(readdirSync(tmp)).toEqual(["a.pix"]);
	});

	it("fails when any of several files is bad", () => {
		write("good.pix", GOOD);
		write("bad.pix", BAD_PARSE);
		const r = run(["check", "good.pix", "bad.pix"]);
		expect(r.code).toBe(1);
		expect(r.stderr).toContain("bad.pix:");
		expect(r.stderr).not.toContain("good.pix:");
	});

	it("emits NDJSON with a stable shape and only NDJSON on stdout", () => {
		write("good.pix", GOOD);
		write("bad.pix", BAD_PARSE);
		const r = run(["check", "--json", "good.pix", "bad.pix"]);
		expect(r.code).toBe(1);
		const lines = r.stdout.trimEnd().split("\n");
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) {
			const obj = JSON.parse(line);
			expect(Object.keys(obj).sort()).toEqual(KEYS);
			expect(obj.file).toBe("bad.pix");
			expect(obj.severity).toBe("error");
			expect(typeof obj.line).toBe("number");
		}
		expect(r.stderr).toBe("");
	});

	it("expands quoted globs", () => {
		write("a.pix", GOOD);
		write("b.pix", BAD_PARSE);
		const r = run(["check", "*.pix"]);
		expect(r.code).toBe(1);
		expect(r.stderr).toContain("b.pix:");
		expect(r.stderr).not.toContain("a.pix:");
	});

	it("fails on a glob with no matches", () => {
		const r = run(["check", "--json", "*.pix"]);
		expect(r.code).toBe(1);
		expect(JSON.parse(r.stdout.trim()).code).toBe("io.no_match");
	});

	it("reports a missing file as io.read_failed", () => {
		const r = run(["check", "--json", "nope.pix"]);
		expect(r.code).toBe(1);
		expect(JSON.parse(r.stdout.trim()).code).toBe("io.read_failed");
	});

	it("dry-renders every sprite, catching a bad later sprite", () => {
		write("m.pix", BAD_RENDER);
		const r = run(["check", "--json", "m.pix"]);
		expect(r.code).toBe(1);
		const codes = r.stdout
			.trim()
			.split("\n")
			.map((l) => JSON.parse(l).code);
		expect(codes.some((c) => c.startsWith("render."))).toBe(true);
	});
});

describe("build --all", () => {
	it("renders every sprite to <dir>/<name>.png", () => {
		write("s.pix", THREE);
		const r = run(["build", "s.pix", "--all", "-o", "out"]);
		expect(r.code).toBe(0);
		expect(readdirSync(join(tmp, "out")).sort()).toEqual([
			"a.png",
			"b.png",
			"c.png",
		]);
		for (const n of ["a", "b", "c"]) {
			expect(readFileSync(join(tmp, "out", `${n}.png`)).subarray(0, 8)).toEqual(
				PNG_MAGIC,
			);
		}
	});

	it("writes nothing when a sprite is bad", () => {
		write("m.pix", BAD_RENDER);
		const r = run(["build", "m.pix", "--all", "-o", "out"]);
		expect(r.code).toBe(1);
		expect(existsSync(join(tmp, "out"))).toBe(false);
	});

	it("rejects duplicate sprite names", () => {
		write("d.pix", `${GOOD}\n${GOOD}\n`);
		const r = run(["build", "d.pix", "--all", "-o", "out", "--json"]);
		expect(r.code).toBe(1);
		expect(JSON.parse(r.stdout.trim().split("\n")[0]).code).toBe(
			"build.duplicate_sprite",
		);
	});

	it("exits 2 when combined with --sprite", () => {
		write("s.pix", THREE);
		mkdirSync(join(tmp, "out"));
		const r = run(["build", "s.pix", "--all", "--sprite", "a", "-o", "out"]);
		expect(r.code).toBe(2);
	});
});

describe("build --json", () => {
	it("emits NDJSON on stdout and exits 1 on error", () => {
		write("bad.pix", BAD_PARSE);
		const r = run(["build", "bad.pix", "-o", "x.png", "--json"]);
		expect(r.code).toBe(1);
		const obj = JSON.parse(r.stdout.trim().split("\n")[0]);
		expect(Object.keys(obj).sort()).toEqual(KEYS);
		expect(r.stderr).toBe("");
		expect(existsSync(join(tmp, "x.png"))).toBe(false);
	});
});
