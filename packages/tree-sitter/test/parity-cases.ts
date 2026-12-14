export type Outcome = "accept" | "reject";

export interface ParityCase {
	name: string;
	src: string;
	core: Outcome;
	ts: Outcome;
	note?: string;
}

const P = "palette p { black k #000 white w #fff }\n";

export const CASES: ParityCase[] = [
	{ name: "empty file", src: "", core: "accept", ts: "accept" },
	{ name: "empty palette", src: "palette p {}", core: "accept", ts: "accept" },
	{
		name: "multi-entry palette",
		src: P,
		core: "accept",
		ts: "accept",
	},
	{
		name: "hex #abc",
		src: "palette p { a b #abc }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "hex #abcd",
		src: "palette p { a b #abcd }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "hex 5 digits",
		src: "palette p { a b #12345 }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "hex 8 digits",
		src: "palette p { a b #11223344 }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "hex 2 digits",
		src: "palette p { a b #ab }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "hex without #",
		src: "palette p { a b abc }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "keyword as palette name",
		src: "palette fill {}",
		core: "reject",
		ts: "accept",
		note: "known divergence: core lexes the keyword token, tree-sitter keyword extraction lets it be an identifier here",
	},
	{
		name: "keyword as palette short",
		src: "palette p { a flip #000 }",
		core: "reject",
		ts: "accept",
		note: "known divergence: core lexes the keyword token, tree-sitter keyword extraction lets it be an identifier here",
	},
	{
		name: "keyword-prefixed identifiers",
		src: "palette palettex { fillr sprite_x #000 }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "dimensions 4x4",
		src: "sprite s 4x4 {}",
		core: "accept",
		ts: "accept",
	},
	{
		name: "dimensions 4X4",
		src: "sprite s 4X4 {}",
		core: "reject",
		ts: "reject",
	},
	{
		name: "dimensions 0x0",
		src: "sprite s 0x0 {}",
		core: "accept",
		ts: "accept",
	},
	{
		name: "dimensions with spaces",
		src: "sprite s 4 x 4 {}",
		core: "reject",
		ts: "reject",
	},
	{
		name: "dimensions missing height",
		src: "sprite s 4x {}",
		core: "reject",
		ts: "reject",
	},
	{
		name: "cell grid with / separators",
		src: `${P}sprite s 2x2 palette=p { k w / w k }`,
		core: "accept",
		ts: "accept",
	},
	{
		name: "trailing / separator",
		src: `${P}sprite s 2x1 palette=p { k w / }`,
		core: "accept",
		ts: "accept",
	},
	{
		name: "leading / separator",
		src: `${P}sprite s 2x1 palette=p { / k w }`,
		core: "accept",
		ts: "accept",
	},
	{
		name: "cells mixed with ops",
		src: `${P}sprite s 2x2 palette=p { k w fill k }`,
		core: "accept",
		ts: "accept",
	},
	{
		name: "transparent cells and hex cells",
		src: "sprite s 3x1 { . #fff #ff0000 }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "comment at EOF without newline",
		src: "palette p {} // trailing",
		core: "accept",
		ts: "accept",
	},
	{
		name: "comment inside body",
		src: "sprite s 2x1 {\n// row\n. .\n}",
		core: "accept",
		ts: "accept",
	},
	{
		name: "comment directly after cell",
		src: "sprite s 1x1 { .// c\n}",
		core: "accept",
		ts: "accept",
	},
	{
		name: "// vs / / separators",
		src: "sprite s 1x2 { . / . }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "flip h",
		src: "sprite s 2x2 { fill . flip h }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "flip z (bad axis)",
		src: "sprite s 2x2 { fill . flip z }",
		core: "accept",
		ts: "accept",
		note: "core parser accepts any axis too; the error only appears at render (render.bad_axis)",
	},
	{
		name: "flip without axis",
		src: "sprite s 2x2 { flip }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "rect missing coords",
		src: "sprite s 2x2 { rect . }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "circle without radius",
		src: "sprite s 4x4 { circle 2,2 . }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "rect without value",
		src: "sprite s 4x4 { rect 1,1 2,2 }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "all ops",
		src: "sprite s 4x4 { fill . rect 0,0 1,1 #fff pixel 2,2 . line 0,0 3,3 . circle 2,2 1 . flip v }",
		core: "accept",
		ts: "accept",
	},
	{
		name: "unclosed palette brace",
		src: "palette p { a b #000",
		core: "reject",
		ts: "reject",
	},
	{
		name: "unclosed sprite brace",
		src: "sprite s 1x1 { .",
		core: "reject",
		ts: "reject",
	},
	{
		name: "multiple declarations",
		src: `${P}sprite a 1x1 palette=p { k }\nsprite b 1x1 palette=p { w }`,
		core: "accept",
		ts: "accept",
	},
	{ name: "lone dot", src: ".", core: "reject", ts: "reject" },
	{
		name: "palette= without name",
		src: "sprite s 1x1 palette= { . }",
		core: "reject",
		ts: "reject",
	},
	{
		name: "CRLF line endings",
		src: "palette p { a b #000 }\r\nsprite s 1x1 palette=p {\r\n a // c\r\n}\r\n",
		core: "accept",
		ts: "accept",
	},
];
