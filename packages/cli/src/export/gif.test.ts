import { describe, expect, it } from "vitest";
import { encodeGif, GifError } from "./gif.js";

const frame = (w: number, h: number, px: number[][]) => ({
	width: w,
	height: h,
	data: new Uint8Array(px.flat()),
});

function lzwDecode(data: number[], minCode: number, count: number): number[] {
	const clear = 1 << minCode;
	const eoi = clear + 1;
	let size = minCode + 1;
	let table: number[][] = [];
	const reset = () => {
		table = [];
		for (let i = 0; i < clear; i++) table.push([i]);
		table.push([], []);
		size = minCode + 1;
	};
	reset();
	const out: number[] = [];
	let prev: number[] | null = null;
	let pos = 0;
	const read = () => {
		let v = 0;
		for (let b = 0; b < size; b++, pos++) {
			v |= ((data[pos >> 3] >> (pos & 7)) & 1) << b;
		}
		return v;
	};
	while (out.length < count) {
		const code = read();
		if (code === clear) {
			reset();
			prev = null;
			continue;
		}
		if (code === eoi) break;
		let entry: number[];
		if (code < table.length) entry = table[code];
		else if (prev) entry = [...prev, prev[0]];
		else throw new Error("bad code");
		out.push(...entry);
		if (prev) table.push([...prev, entry[0]]);
		if (table.length === 1 << size && size < 12) size++;
		prev = entry;
	}
	return out;
}

interface Parsed {
	width: number;
	height: number;
	palette: number[][];
	delays: number[];
	frames: number[][];
	loop: boolean;
}

function parse(buf: Uint8Array): Parsed {
	const b = [...buf];
	expect(Buffer.from(b.slice(0, 6)).toString()).toBe("GIF89a");
	const width = b[6] | (b[7] << 8);
	const height = b[8] | (b[9] << 8);
	const tableLen = 1 << ((b[10] & 7) + 1);
	const palette: number[][] = [];
	let p = 13;
	for (let i = 0; i < tableLen; i++, p += 3) palette.push(b.slice(p, p + 3));
	const out: Parsed = {
		width,
		height,
		palette,
		delays: [],
		frames: [],
		loop: false,
	};
	while (b[p] !== 0x3b) {
		if (b[p] === 0x21) {
			const label = b[p + 1];
			if (label === 0xf9) out.delays.push(b[p + 4] | (b[p + 5] << 8));
			if (label === 0xff) out.loop = true;
			p += 2;
			while (b[p] !== 0) p += b[p] + 1;
			p++;
		} else if (b[p] === 0x2c) {
			const minCode = b[p + 10];
			p += 11;
			const data: number[] = [];
			while (b[p] !== 0) {
				data.push(...b.slice(p + 1, p + 1 + b[p]));
				p += b[p] + 1;
			}
			p++;
			out.frames.push(lzwDecode(data, minCode, width * height));
		} else throw new Error(`unexpected byte ${b[p]} at ${p}`);
	}
	return out;
}

const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const none = [0, 0, 0, 0];

describe("encodeGif", () => {
	const frames = [frame(2, 2, [red, blue, none, red]), frame(1, 1, [blue])];

	it("writes dimensions, frame count, delay and loop", () => {
		const g = parse(encodeGif(frames, 10));
		expect([g.width, g.height]).toEqual([2, 2]);
		expect(g.frames).toHaveLength(2);
		expect(g.delays).toEqual([10, 10]);
		expect(g.loop).toBe(true);
	});

	it("round-trips pixels (padding and transparency)", () => {
		const g = parse(encodeGif(frames, 8));
		expect(g.delays[0]).toBe(13);
		const rgb = (i: number) => g.palette[i];
		expect(g.frames[0][2]).toBe(0);
		expect(rgb(g.frames[0][0])).toEqual([255, 0, 0]);
		expect(rgb(g.frames[0][1])).toEqual([0, 0, 255]);
		expect(rgb(g.frames[1][0])).toEqual([0, 0, 255]);
		expect(g.frames[1][1]).toBe(0);
	});

	it("round-trips a large noisy frame through LZW table resets", () => {
		const w = 128;
		const px: number[][] = [];
		for (let i = 0; i < w * w; i++) {
			const v = (i * 2654435761) >>> 0;
			px.push([(v >>> 16) % 200, 0, 0, 255]);
		}
		const f = frame(w, w, px);
		const g = parse(encodeGif([f], 8));
		const decoded = g.frames[0].flatMap((idx) => [...g.palette[idx], 255]);
		expect(decoded).toEqual([...f.data]);
	});

	it("is deterministic", () => {
		expect(encodeGif(frames, 8)).toEqual(encodeGif(frames, 8));
	});

	it("rejects more than 255 colors", () => {
		const px = Array.from({ length: 256 }, (_, i) => [i, 0, 0, 255]);
		expect(() => encodeGif([frame(256, 1, px)], 8)).toThrow(GifError);
	});
});
