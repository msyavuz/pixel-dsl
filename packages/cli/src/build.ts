import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
import {
	type Diagnostic,
	encodePng,
	parse,
	RenderError,
	render,
	renderAll,
	renderPixels,
} from "@pixel-dsl/core";
import { encodeGif, GifError } from "./export/gif.js";
import { atlasJson, packSheet, parseSheetLayout } from "./export/sheet.js";
import { toSvg } from "./export/svg.js";
import { formatDiagnostics } from "./format.js";

export type OutputFormat = "png" | "svg" | "gif";

export class UsageError extends Error {}

export function inferFormat(output: string): OutputFormat {
	const ext = extname(output).toLowerCase();
	if (ext === ".png") return "png";
	if (ext === ".svg") return "svg";
	if (ext === ".gif") return "gif";
	throw new UsageError(
		`cannot infer output format from \`${output}\` (expected .png, .svg or .gif)`,
	);
}

export interface CompileOpts {
	scale?: number;
	spriteName?: string;
}

export interface CompileResult {
	bytes?: Uint8Array;
	errors: Diagnostic[];
}

export function compile(source: string, opts: CompileOpts = {}): CompileResult {
	const { ast, errors } = parse(source);
	if (!ast || errors.length > 0) {
		return { errors };
	}
	try {
		const bytes = render(ast, {
			scale: opts.scale,
			spriteName: opts.spriteName,
		});
		return { bytes, errors: [] };
	} catch (e) {
		if (e instanceof RenderError) {
			return { errors: [e.diagnostic] };
		}
		throw e;
	}
}

export interface BuildArgs {
	input: string;
	output: string;
	scale?: number;
	sprite?: string;
	sheet?: string | true;
	fps?: number;
}

export interface BuildOutcome {
	ok: boolean;
	errors: Diagnostic[];
}

export interface OutputFile {
	path: string;
	data: Uint8Array | string;
}

export function buildFiles(
	source: string,
	args: BuildArgs,
): { files?: OutputFile[]; errors: Diagnostic[] } {
	const format = inferFormat(args.output);
	const layout =
		args.sheet === undefined ? undefined : parseSheetLayout(args.sheet);
	if (layout && format !== "png") {
		throw new UsageError("--sheet requires a .png output");
	}
	const { ast, errors } = parse(source);
	if (!ast || errors.length > 0) return { errors };
	const scale = args.scale ?? 1;
	try {
		if (layout) {
			const sheet = packSheet(renderAll(ast, { scale }), layout);
			return {
				files: [
					{
						path: args.output,
						data: encodePng(sheet.width, sheet.height, sheet.data),
					},
					{
						path: args.output.replace(/\.[^.]*$/, ".json"),
						data: atlasJson(sheet.atlas),
					},
				],
				errors: [],
			};
		}
		if (format === "gif") {
			const data = encodeGif(renderAll(ast, { scale }), args.fps ?? 8);
			return { files: [{ path: args.output, data }], errors: [] };
		}
		if (format === "svg") {
			const img = renderPixels(ast, { spriteName: args.sprite });
			return {
				files: [{ path: args.output, data: toSvg(img, scale) }],
				errors: [],
			};
		}
		const data = render(ast, { scale, spriteName: args.sprite });
		return { files: [{ path: args.output, data }], errors: [] };
	} catch (e) {
		if (e instanceof RenderError) return { errors: [e.diagnostic] };
		if (e instanceof GifError) {
			return {
				errors: [
					{
						code: "export.gif",
						severity: "error",
						message: e.message,
						loc: { line: 1, col: 1 },
					},
				],
			};
		}
		throw e;
	}
}

export function runBuild(args: BuildArgs): BuildOutcome {
	const source = readFileSync(args.input, "utf8");
	const { files, errors } = buildFiles(source, args);
	if (!files) {
		process.stderr.write(`${formatDiagnostics(errors, args.input)}\n`);
		return { ok: false, errors };
	}
	for (const f of files) {
		writeFileSync(
			f.path,
			typeof f.data === "string" ? f.data : Buffer.from(f.data),
		);
	}
	return { ok: true, errors: [] };
}
