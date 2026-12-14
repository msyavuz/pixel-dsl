import fc from "fast-check";
import type {
	OpValue,
	PaletteDecl,
	Program,
	SpriteDecl,
	SpriteOp,
} from "../ast.js";

export const SEED = 20260101;
export const RUNS = 150;

const loc = { line: 1, col: 1 };
const SHORTS = ["a", "b", "c"];

const validHex = fc
	.array(fc.constantFrom(..."0123456789abcdefABCDEF"), {
		minLength: 6,
		maxLength: 6,
	})
	.map((cs) => `#${cs.join("")}`);

const anyHex = fc.oneof(
	{ weight: 8, arbitrary: validHex },
	{ weight: 1, arbitrary: fc.string({ maxLength: 8 }) },
);

export function paletteDecl(name: string): fc.Arbitrary<PaletteDecl> {
	return fc.array(validHex, { minLength: 3, maxLength: 3 }).map((hexes) => ({
		type: "PaletteDecl",
		name,
		loc,
		entries: SHORTS.map((s, i) => ({
			type: "PaletteEntry",
			long: s,
			short: s,
			hex: hexes[i],
			loc,
		})),
	}));
}

export function opValue(allowInvalid: boolean): fc.Arbitrary<OpValue> {
	const hex = allowInvalid ? anyHex : validHex;
	const ref = allowInvalid
		? fc.oneof(fc.constantFrom(...SHORTS), fc.string({ maxLength: 3 }))
		: fc.constantFrom(...SHORTS);
	return fc.oneof(
		ref.map((name) => ({ type: "PaletteRef" as const, name, loc })),
		hex.map((h) => ({ type: "HexValue" as const, hex: h, loc })),
		fc.constant({ type: "TransparentCell" as const, loc }),
	);
}

export const coord = fc.integer({ min: -50, max: 150 });
export const radius = fc.integer({ min: 0, max: 100 });

export function spriteOp(
	allowInvalid: boolean,
	axes: fc.Arbitrary<string> = fc.constantFrom("h", "v"),
): fc.Arbitrary<SpriteOp> {
	const value = opValue(allowInvalid);
	return fc.oneof(
		value.map((v) => ({ type: "FillOp" as const, value: v, loc })),
		fc.tuple(coord, coord, coord, coord, value).map(([x0, y0, x1, y1, v]) => ({
			type: "RectOp" as const,
			x0,
			y0,
			x1,
			y1,
			value: v,
			loc,
		})),
		fc.tuple(coord, coord, value).map(([x, y, v]) => ({
			type: "PixelOp" as const,
			x,
			y,
			value: v,
			loc,
		})),
		fc.tuple(coord, coord, coord, coord, value).map(([x0, y0, x1, y1, v]) => ({
			type: "LineOp" as const,
			x0,
			y0,
			x1,
			y1,
			value: v,
			loc,
		})),
		fc.tuple(coord, coord, radius, value).map(([cx, cy, r, v]) => ({
			type: "CircleOp" as const,
			cx,
			cy,
			r,
			value: v,
			loc,
		})),
		axes.map((axis) => ({ type: "FlipOp" as const, axis, loc })),
	);
}

export function sprite(
	allowInvalid: boolean,
	ops: fc.Arbitrary<SpriteOp[]> = fc.array(spriteOp(allowInvalid), {
		minLength: 1,
		maxLength: 8,
	}),
): fc.Arbitrary<SpriteDecl> {
	return fc
		.tuple(
			fc.integer({ min: 1, max: 64 }),
			fc.integer({ min: 1, max: 64 }),
			ops,
		)
		.map(([width, height, o]) => ({
			type: "SpriteDecl",
			name: "s",
			width,
			height,
			palette: "p",
			cells: [],
			ops: o,
			loc,
		}));
}

export function program(allowInvalid: boolean): fc.Arbitrary<Program> {
	return fc
		.tuple(paletteDecl("p"), sprite(allowInvalid))
		.map(([p, s]) => ({ type: "Program", palettes: [p], sprites: [s] }));
}

export function programWithOps(
	ops: fc.Arbitrary<SpriteOp[]>,
): fc.Arbitrary<Program> {
	return fc
		.tuple(paletteDecl("p"), sprite(false, ops))
		.map(([p, s]) => ({ type: "Program", palettes: [p], sprites: [s] }));
}
