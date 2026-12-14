import {
	type Diagnostic,
	type Program,
	parse,
	RenderError,
	renderPixels,
	type SpriteDecl,
} from "@pixel-dsl/core";

export interface PaletteInfo {
	name: string;
	entryCount: number;
	swatches: string[];
}

export interface SpriteInfo {
	name: string;
	width: number;
	height: number;
	palette: string | null;
	body: "cells" | "ops" | "mixed" | "empty";
	opCount: number;
	colours: string[];
	bbox: { x0: number; y0: number; x1: number; y1: number } | null;
	error?: string;
}

export interface FileInfo {
	palettes: PaletteInfo[];
	sprites: SpriteInfo[];
}

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

function inspectSprite(program: Program, s: SpriteDecl): SpriteInfo {
	const info: SpriteInfo = {
		name: s.name,
		width: s.width,
		height: s.height,
		palette: s.palette ?? null,
		body:
			s.cells.length > 0 && s.ops.length > 0
				? "mixed"
				: s.ops.length > 0
					? "ops"
					: s.cells.length > 0
						? "cells"
						: "empty",
		opCount: s.ops.length,
		colours: [],
		bbox: null,
	};
	try {
		const { data } = renderPixels(program, { spriteName: s.name });
		const colours = new Set<string>();
		let x0 = s.width;
		let y0 = s.height;
		let x1 = -1;
		let y1 = -1;
		for (let y = 0; y < s.height; y++) {
			for (let x = 0; x < s.width; x++) {
				const i = (y * s.width + x) * 4;
				if (data[i + 3] === 0) continue;
				colours.add(
					`#${hex2(data[i])}${hex2(data[i + 1])}${hex2(data[i + 2])}`,
				);
				x0 = Math.min(x0, x);
				y0 = Math.min(y0, y);
				x1 = Math.max(x1, x);
				y1 = Math.max(y1, y);
			}
		}
		info.colours = [...colours];
		if (x1 >= 0) info.bbox = { x0, y0, x1, y1 };
	} catch (e) {
		if (!(e instanceof RenderError)) throw e;
		info.error = e.message;
	}
	return info;
}

export function inspect(source: string): {
	info?: FileInfo;
	errors: Diagnostic[];
} {
	const { ast, errors } = parse(source);
	if (!ast || errors.length > 0) return { errors };
	return {
		errors: [],
		info: {
			palettes: ast.palettes.map((p) => ({
				name: p.name,
				entryCount: p.entries.length,
				swatches: p.entries.map((e) => e.hex),
			})),
			sprites: ast.sprites.map((s) => inspectSprite(ast, s)),
		},
	};
}

export function formatInfo(info: FileInfo): string {
	const lines: string[] = [];
	lines.push(`palettes (${info.palettes.length})`);
	for (const p of info.palettes) {
		lines.push(`  ${p.name}: ${p.entryCount} entries  ${p.swatches.join(" ")}`);
	}
	lines.push(`sprites (${info.sprites.length})`);
	for (const s of info.sprites) {
		const ops =
			s.body === "cells" || s.body === "empty" ? "" : `, ${s.opCount} ops`;
		lines.push(
			`  ${s.name}: ${s.width}x${s.height} palette=${s.palette ?? "-"} body=${s.body}${ops}`,
		);
		if (s.error) {
			lines.push(`    error: ${s.error}`);
			continue;
		}
		lines.push(`    colours: ${s.colours.join(" ") || "-"}`);
		lines.push(
			`    bbox: ${s.bbox ? `${s.bbox.x0},${s.bbox.y0} ${s.bbox.x1},${s.bbox.y1}` : "empty"}`,
		);
	}
	return lines.join("\n");
}
