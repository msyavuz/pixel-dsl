import { globSync, readFileSync } from "node:fs";
import type { Diagnostic } from "@pixel-dsl/core";
import { checkSource } from "./build.js";
import { emitDiagnostics } from "./format.js";

const GLOB_CHARS = /[*?[{]/;

export function expandInputs(args: string[]): {
	files: string[];
	unmatched: string[];
} {
	const files: string[] = [];
	const unmatched: string[] = [];
	for (const arg of args) {
		if (!GLOB_CHARS.test(arg)) {
			files.push(arg);
			continue;
		}
		const matches = globSync(arg).sort();
		if (matches.length === 0) unmatched.push(arg);
		files.push(...matches);
	}
	return { files: [...new Set(files)], unmatched };
}

export function runCheck(opts: { files: string[]; json?: boolean }): {
	ok: boolean;
} {
	const json = opts.json ?? false;
	const { files, unmatched } = expandInputs(opts.files);
	let ok = true;
	for (const pattern of unmatched) {
		ok = false;
		emitDiagnostics(
			[
				{
					code: "io.no_match",
					severity: "error",
					message: "No files match this pattern.",
					loc: { line: 1, col: 1 },
				},
			],
			pattern,
			json,
		);
	}
	for (const file of files) {
		let diags: Diagnostic[];
		try {
			diags = checkSource(readFileSync(file, "utf8")).errors;
		} catch (e) {
			diags = [
				{
					code: "io.read_failed",
					severity: "error",
					message: `Cannot read file: ${(e as Error).message}`,
					loc: { line: 1, col: 1 },
				},
			];
		}
		emitDiagnostics(diags, file, json);
		if (diags.some((d) => d.severity === "error")) ok = false;
	}
	return { ok };
}
