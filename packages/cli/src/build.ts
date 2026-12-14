import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Diagnostic, parse, RenderError, render } from "@pixel-dsl/core";
import { emitDiagnostics } from "./format.js";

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

export interface RenderedSprite {
	name: string;
	bytes: Uint8Array;
}

export interface RenderAllResult {
	files: RenderedSprite[];
	errors: Diagnostic[];
}

export function renderAll(
	source: string,
	opts: { scale?: number } = {},
): RenderAllResult {
	const { ast, errors: parseErrors } = parse(source);
	if (!ast || parseErrors.length > 0) {
		return { files: [], errors: parseErrors };
	}
	if (ast.sprites.length === 0) {
		return { files: [], errors: compile(source, opts).errors };
	}
	const files: RenderedSprite[] = [];
	const errors: Diagnostic[] = [];
	const seen = new Set<string>();
	for (const sprite of ast.sprites) {
		if (seen.has(sprite.name)) {
			errors.push({
				code: "build.duplicate_sprite",
				severity: "error",
				message: `Duplicate sprite name \`${sprite.name}\`.`,
				loc: sprite.loc,
				hint: "Each sprite needs a unique name so its output file does not collide.",
			});
			continue;
		}
		seen.add(sprite.name);
		try {
			files.push({
				name: sprite.name,
				bytes: render(ast, { scale: opts.scale, spriteName: sprite.name }),
			});
		} catch (e) {
			if (e instanceof RenderError) errors.push(e.diagnostic);
			else throw e;
		}
	}
	return { files, errors };
}

export function checkSource(source: string): { errors: Diagnostic[] } {
	return { errors: renderAll(source).errors };
}

export interface BuildArgs {
	input: string;
	output: string;
	scale?: number;
	sprite?: string;
	all?: boolean;
	json?: boolean;
}

export interface BuildOutcome {
	ok: boolean;
	errors: Diagnostic[];
}

export function runBuild(args: BuildArgs): BuildOutcome {
	const source = readFileSync(args.input, "utf8");
	const json = args.json ?? false;
	if (args.all) {
		const { files, errors } = renderAll(source, { scale: args.scale });
		if (errors.length > 0) {
			emitDiagnostics(errors, args.input, json);
			return { ok: false, errors };
		}
		mkdirSync(args.output, { recursive: true });
		for (const f of files) {
			writeFileSync(join(args.output, `${f.name}.png`), Buffer.from(f.bytes));
		}
		return { ok: true, errors: [] };
	}
	const { bytes, errors } = compile(source, {
		scale: args.scale,
		spriteName: args.sprite,
	});
	if (!bytes) {
		emitDiagnostics(errors, args.input, json);
		return { ok: false, errors };
	}
	writeFileSync(args.output, Buffer.from(bytes));
	return { ok: true, errors: [] };
}
