import type { NamedImage } from "@pixel-dsl/core";

export type SheetLayout =
	| { kind: "horizontal" }
	| { kind: "grid"; cols: number };

export interface AtlasFrame {
	name: string;
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface PackedSheet {
	width: number;
	height: number;
	data: Uint8Array;
	atlas: { frames: AtlasFrame[] };
}

export function parseSheetLayout(spec: string | true): SheetLayout {
	if (spec === true || spec === "horizontal") return { kind: "horizontal" };
	const m = /^grid:(\d+)$/.exec(spec);
	if (m && Number(m[1]) >= 1) return { kind: "grid", cols: Number(m[1]) };
	throw new Error(
		`--sheet must be \`horizontal\` or \`grid:N\` with N >= 1 (got ${spec})`,
	);
}

export function packSheet(
	images: NamedImage[],
	layout: SheetLayout,
): PackedSheet {
	const cols = layout.kind === "grid" ? layout.cols : images.length;
	const frames: AtlasFrame[] = [];
	let width = 0;
	let y = 0;
	for (let start = 0; start < images.length; start += cols) {
		const row = images.slice(start, start + cols);
		let x = 0;
		for (const img of row) {
			frames.push({ name: img.name, x, y, w: img.width, h: img.height });
			x += img.width;
		}
		width = Math.max(width, x);
		y += Math.max(...row.map((i) => i.height));
	}
	const height = y;
	const data = new Uint8Array(width * height * 4);
	images.forEach((img, n) => {
		const f = frames[n];
		for (let row = 0; row < img.height; row++) {
			data.set(
				img.data.subarray(row * img.width * 4, (row + 1) * img.width * 4),
				((f.y + row) * width + f.x) * 4,
			);
		}
	});
	return { width, height, data, atlas: { frames } };
}

export function atlasJson(atlas: PackedSheet["atlas"]): string {
	return `${JSON.stringify(atlas, null, 2)}\n`;
}
