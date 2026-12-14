import type { RenderedImage } from "@pixel-dsl/core";

const MAX_COLORS = 255;

export class GifError extends Error {}

function lzw(indices: Uint8Array, minCode: number): number[] {
	const out: number[] = [];
	let cur = 0;
	let nbits = 0;
	let codeSize = minCode + 1;
	const clear = 1 << minCode;
	const eoi = clear + 1;
	let next = eoi + 1;
	let dict = new Map<number, number>();
	const emit = (code: number) => {
		cur |= code << nbits;
		nbits += codeSize;
		while (nbits >= 8) {
			out.push(cur & 0xff);
			cur >>>= 8;
			nbits -= 8;
		}
	};
	emit(clear);
	let prefix = indices[0];
	for (let i = 1; i < indices.length; i++) {
		const k = indices[i];
		const key = (prefix << 8) | k;
		const hit = dict.get(key);
		if (hit !== undefined) {
			prefix = hit;
			continue;
		}
		emit(prefix);
		if (next < 4096) {
			dict.set(key, next++);
			if (next > 1 << codeSize && codeSize < 12) codeSize++;
		} else {
			emit(clear);
			dict = new Map();
			next = eoi + 1;
			codeSize = minCode + 1;
		}
		prefix = k;
	}
	emit(prefix);
	emit(eoi);
	if (nbits > 0) out.push(cur & 0xff);
	return out;
}

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];

function subBlocks(bytes: number[]): number[] {
	const out: number[] = [];
	for (let i = 0; i < bytes.length; i += 255) {
		const chunk = bytes.slice(i, i + 255);
		out.push(chunk.length, ...chunk);
	}
	out.push(0);
	return out;
}

export function encodeGif(frames: RenderedImage[], fps: number): Uint8Array {
	if (frames.length === 0) throw new GifError("GIF needs at least one frame.");
	if (!Number.isInteger(fps) || fps < 1) {
		throw new GifError(`fps must be a positive integer, got ${fps}.`);
	}
	const width = Math.max(...frames.map((f) => f.width));
	const height = Math.max(...frames.map((f) => f.height));

	const colors = new Set<number>();
	for (const f of frames) {
		for (let i = 0; i < f.data.length; i += 4) {
			if (f.data[i + 3] >= 128) {
				colors.add((f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2]);
			}
		}
	}
	if (colors.size > MAX_COLORS) {
		throw new GifError(
			`GIF supports at most ${MAX_COLORS} colors plus transparency; the sprites use ${colors.size}.`,
		);
	}
	const palette = [...colors].sort((a, b) => a - b);
	const index = new Map(palette.map((c, i) => [c, i + 1]));
	const bits = Math.max(1, Math.ceil(Math.log2(palette.length + 1)));
	const tableSize = 1 << bits;
	const minCode = Math.max(2, bits);
	const delay = Math.max(1, Math.round(100 / fps));

	const bytes: number[] = [
		...Buffer.from("GIF89a"),
		...u16(width),
		...u16(height),
		0x80 | ((bits - 1) << 4) | (bits - 1),
		0,
		0,
	];
	for (let i = 0; i < tableSize; i++) {
		const c = i === 0 ? 0 : (palette[i - 1] ?? 0);
		bytes.push((c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff);
	}
	bytes.push(0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0);

	for (const f of frames) {
		const px = new Uint8Array(width * height);
		for (let y = 0; y < f.height; y++) {
			for (let x = 0; x < f.width; x++) {
				const i = (y * f.width + x) * 4;
				if (f.data[i + 3] < 128) continue;
				const c = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2];
				px[y * width + x] = index.get(c) ?? 0;
			}
		}
		bytes.push(0x21, 0xf9, 4, (2 << 2) | 1, ...u16(delay), 0, 0);
		bytes.push(0x2c, 0, 0, 0, 0, ...u16(width), ...u16(height), 0);
		bytes.push(minCode, ...subBlocks(lzw(px, minCode)));
	}
	bytes.push(0x3b);
	return Uint8Array.from(bytes);
}
