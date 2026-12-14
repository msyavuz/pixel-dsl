import { describe, expect, it } from "vitest";
import { toSvg } from "./svg.js";

const img = (w: number, h: number, px: number[][]) => ({
	width: w,
	height: h,
	data: new Uint8Array(px.flat()),
});

describe("toSvg", () => {
	const check = img(2, 2, [
		[0, 0, 0, 255],
		[255, 255, 255, 255],
		[255, 255, 255, 255],
		[0, 0, 0, 255],
	]);

	it("emits one rect per run", () => {
		expect(toSvg(check)).toMatchInlineSnapshot(`
			"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2" width="2" height="2" shape-rendering="crispEdges">
			<rect x="0" y="0" width="1" height="1" fill="#000000"/>
			<rect x="1" y="0" width="1" height="1" fill="#ffffff"/>
			<rect x="0" y="1" width="1" height="1" fill="#ffffff"/>
			<rect x="1" y="1" width="1" height="1" fill="#000000"/>
			</svg>
			"
		`);
	});

	it("scales width/height but keeps the viewBox in sprite units", () => {
		const svg = toSvg(check, 8);
		expect(svg).toContain('viewBox="0 0 2 2" width="16" height="16"');
	});

	it("merges runs, skips transparent, uses fill-opacity", () => {
		const svg = toSvg(
			img(4, 1, [
				[255, 0, 0, 255],
				[255, 0, 0, 255],
				[0, 0, 0, 0],
				[0, 0, 255, 128],
			]),
		);
		expect(svg).toContain(
			'<rect x="0" y="0" width="2" height="1" fill="#ff0000"/>',
		);
		expect(svg).toContain('fill="#0000ff" fill-opacity="0.502"');
		expect(svg.match(/<rect/g)).toHaveLength(2);
	});

	it("is deterministic", () => {
		expect(toSvg(check, 3)).toBe(toSvg(check, 3));
	});
});
