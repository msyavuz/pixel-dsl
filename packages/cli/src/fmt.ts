import { readFileSync, writeFileSync } from "node:fs";
import { format } from "@pixel-dsl/core";
import { formatDiagnostics } from "./format.js";

export interface FmtArgs {
	files: string[];
	check?: boolean;
}

export function runFmt(args: FmtArgs): { ok: boolean; changed: string[] } {
	const changed: string[] = [];
	let ok = true;
	for (const file of args.files) {
		const source = readFileSync(file, "utf8");
		const { text, errors } = format(source);
		if (text === undefined) {
			process.stderr.write(`${formatDiagnostics(errors, file)}\n`);
			ok = false;
			continue;
		}
		if (text === source) continue;
		changed.push(file);
		if (args.check) {
			process.stderr.write(`${file}: would reformat\n`);
			ok = false;
		} else {
			writeFileSync(file, text);
		}
	}
	return { ok, changed };
}
