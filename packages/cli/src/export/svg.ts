import type { RenderedImage } from "@pixel-dsl/core";

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

export function toSvg(img: RenderedImage, scale = 1): string {
	const { width, height, data } = img;
	const out: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * scale}" height="${height * scale}" shape-rendering="crispEdges">`,
	];
	for (let y = 0; y < height; y++) {
		let x = 0;
		while (x < width) {
			const i = (y * width + x) * 4;
			const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
			let end = x + 1;
			while (end < width) {
				const j = (y * width + end) * 4;
				if (
					data[j] !== r ||
					data[j + 1] !== g ||
					data[j + 2] !== b ||
					data[j + 3] !== a
				)
					break;
				end++;
			}
			if (a !== 0) {
				const opacity =
					a === 255 ? "" : ` fill-opacity="${Number((a / 255).toFixed(3))}"`;
				out.push(
					`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="#${hex2(r)}${hex2(g)}${hex2(b)}"${opacity}/>`,
				);
			}
			x = end;
		}
	}
	out.push("</svg>", "");
	return out.join("\n");
}
