import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

interface Case {
	id: string;
	kind: "grid" | "ops" | "parse-only";
	w: number;
	h: number;
	scale: number;
	ops?: number;
	runs: number;
	stress?: boolean;
}

const CASES: Case[] = [
	{ id: "16x16@16", kind: "grid", w: 16, h: 16, scale: 16, runs: 3 },
	{ id: "64x64@8", kind: "grid", w: 64, h: 64, scale: 8, runs: 3 },
	{ id: "256x256@4", kind: "grid", w: 256, h: 256, scale: 4, runs: 3 },
	{ id: "512x512@2", kind: "grid", w: 512, h: 512, scale: 2, runs: 3 },
	{ id: "1024x1024@1", kind: "grid", w: 1024, h: 1024, scale: 1, runs: 1 },
	{
		id: "64x64@1 2000 ops",
		kind: "ops",
		w: 64,
		h: 64,
		scale: 1,
		ops: 2000,
		runs: 3,
	},
	{ id: "64x64@1 4096 cells", kind: "grid", w: 64, h: 64, scale: 1, runs: 3 },
	{
		id: "parse-only 500x500 grid",
		kind: "parse-only",
		w: 500,
		h: 500,
		scale: 1,
		runs: 1,
	},
	{
		id: "2048x2048@8 (stress)",
		kind: "grid",
		w: 2048,
		h: 2048,
		scale: 8,
		runs: 1,
		stress: true,
	},
];
const QUICK = 5;
const STRESS_TIMEOUT_MS = 60_000;
const STRESS_HEAP_MB = 4096;

const PALETTE = "palette p {\n\ta a #ff0000\n\tb b #00ff00\n\tc c #0000ff\n}\n";

function prng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function genSource(c: Case): string {
	if (c.stress) return `sprite s ${c.w}x${c.h} {\n\tfill #336699\n}\n`;
	const rnd = prng(42);
	const int = (n: number) => Math.floor(rnd() * n);
	if (c.kind === "ops") {
		const lines = [`${PALETTE}sprite s ${c.w}x${c.h} palette=p {`, "\tfill ."];
		const col = () => "abc"[int(3)];
		for (let i = 0; i < (c.ops ?? 0); i++) {
			const x = () => int(c.w);
			const y = () => int(c.h);
			switch (i % 5) {
				case 0:
					lines.push(`\trect ${x()},${y()} ${x()},${y()} ${col()}`);
					break;
				case 1:
					lines.push(`\tline ${x()},${y()} ${x()},${y()} ${col()}`);
					break;
				case 2:
					lines.push(`\tcircle ${x()},${y()} ${int(8)} ${col()}`);
					break;
				case 3:
					lines.push(
						`\tpixel ${x()},${y()} #${int(0xffffff).toString(16).padStart(6, "0")}`,
					);
					break;
				default:
					lines.push(`\tflip ${rnd() < 0.5 ? "h" : "v"}`);
			}
		}
		lines.push("}");
		return lines.join("\n");
	}
	const rows: string[] = [];
	for (let y = 0; y < c.h; y++) {
		const cells: string[] = [];
		for (let x = 0; x < c.w; x++) {
			const r = rnd();
			if (r < 0.1) cells.push("abc"[int(3)]);
			else if (r < 0.15) cells.push(".");
			else cells.push(`#${int(0x1000000).toString(16).padStart(6, "0")}`);
		}
		rows.push(`\t${cells.join(" ")}`);
	}
	return `${PALETTE}sprite s ${c.w}x${c.h} palette=p {\n${rows.join(" /\n")}\n}\n`;
}

const mb = (b: number) => Math.round((b / 1048576) * 10) / 10;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

async function child(id: string) {
	const c = CASES.find((x) => x.id === id);
	if (!c) throw new Error(`unknown case ${id}`);
	const dist = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		"../packages/core/dist/index.js",
	);
	const core = await import(pathToFileURL(dist).href);
	const gc = (globalThis as { gc?: () => void }).gc;
	const src = genSource(c);
	const t = {
		parse: [] as number[],
		pixels: [] as number[],
		png: [] as number[],
	};
	let rssAfterParse = 0;
	let rssAfterPixels = 0;
	let rssAfterPng = 0;
	let pngBytes = 0;
	const runs = c.runs + (c.runs > 1 ? 1 : 0);
	for (let i = 0; i < runs; i++) {
		const warm = c.runs > 1 && i === 0;
		gc?.();
		let t0 = performance.now();
		const { ast, errors } = core.parse(src);
		const dParse = performance.now() - t0;
		if (!ast) throw new Error(`parse failed: ${errors[0]?.message}`);
		rssAfterParse = process.memoryUsage().rss;
		let dPixels = 0;
		let dPng = 0;
		if (c.kind !== "parse-only") {
			t0 = performance.now();
			core.renderPixels(ast, { scale: c.scale });
			dPixels = performance.now() - t0;
			rssAfterPixels = process.memoryUsage().rss;
			t0 = performance.now();
			const png = core.render(ast, { scale: c.scale });
			dPng = performance.now() - t0;
			pngBytes = png.length;
			rssAfterPng = process.memoryUsage().rss;
		}
		if (!warm) {
			t.parse.push(dParse);
			t.pixels.push(dPixels);
			t.png.push(dPng);
		}
	}
	console.log(
		JSON.stringify({
			ok: true,
			srcBytes: Buffer.byteLength(src),
			parseMs: median(t.parse),
			pixelsMs: c.kind === "parse-only" ? null : median(t.pixels),
			pngMs: c.kind === "parse-only" ? null : median(t.png),
			pngBytes,
			rssParseMB: mb(rssAfterParse),
			rssPixelsMB: mb(rssAfterPixels),
			rssPngMB: mb(rssAfterPng),
			peakRssMB: mb(process.resourceUsage().maxRSS * 1024),
		}),
	);
}

interface Result {
	ok: boolean;
	srcBytes?: number;
	parseMs?: number;
	pixelsMs?: number | null;
	pngMs?: number | null;
	pngBytes?: number;
	peakRssMB?: number;
	outcome?: string;
}

function classify(r: ReturnType<typeof spawnSync>, stderr: string): string {
	if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
		return `timeout (>${STRESS_TIMEOUT_MS / 1000}s)`;
	if (/heap out of memory|ALLOCATION_FAILURE/i.test(stderr))
		return "OOM (V8 heap)";
	const range = stderr.match(/RangeError[^\n]*/);
	if (range) return range[0];
	if (r.signal) return `killed by ${r.signal}`;
	return `exit ${r.status}`;
}

function runCase(c: Case): Result {
	const args = ["--expose-gc"];
	if (c.stress) args.push(`--max-old-space-size=${STRESS_HEAP_MB}`);
	args.push("--import", "tsx", fileURLToPath(import.meta.url), "--case", c.id);
	const r = spawnSync(process.execPath, args, {
		encoding: "utf8",
		timeout: c.stress ? STRESS_TIMEOUT_MS : 600_000,
		maxBuffer: 1 << 24,
	});
	const lastLine = (r.stdout ?? "").trim().split("\n").pop() ?? "";
	if (r.status === 0 && lastLine.startsWith("{")) return JSON.parse(lastLine);
	return { ok: false, outcome: classify(r, r.stderr ?? "") };
}

const fmt = (n: number | null | undefined) =>
	n == null ? "–" : n >= 100 ? n.toFixed(0) : n.toFixed(1);

function main() {
	const dist = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		"../packages/core/dist/index.js",
	);
	if (!existsSync(dist)) {
		console.error("packages/core/dist missing: run `pnpm -r build` first.");
		process.exit(1);
	}
	const quick = process.argv.includes("--quick");
	const cases = quick ? CASES.slice(0, QUICK) : CASES;
	const cpu = os.cpus()[0]?.model ?? "unknown CPU";
	console.log(
		`Node ${process.version}, ${cpu} (${os.cpus().length} cores), ${mb(os.totalmem())} MB RAM\n`,
	);
	console.log(
		"| case | source KB | parse ms | renderPixels ms | render(PNG) ms | peak RSS MB |",
	);
	console.log("|---|---:|---:|---:|---:|---:|");
	for (const c of cases) {
		const r = runCase(c);
		if (r.ok) {
			console.log(
				`| ${c.id} | ${fmt((r.srcBytes ?? 0) / 1024)} | ${fmt(r.parseMs)} | ${fmt(r.pixelsMs)} | ${fmt(r.pngMs)} | ${fmt(r.peakRssMB)} |`,
			);
		} else {
			console.log(`| ${c.id} | – | ${r.outcome} | | | |`);
		}
	}
}

const caseArg = process.argv.indexOf("--case");
if (caseArg > -1) await child(process.argv[caseArg + 1]);
else main();
