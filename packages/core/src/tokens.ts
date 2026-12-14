import { createToken, Lexer } from "chevrotain";

export const WhiteSpace = createToken({
	name: "WhiteSpace",
	pattern: /\s+/,
	group: Lexer.SKIPPED,
});

export const LineComment = createToken({
	name: "LineComment",
	pattern: /\/\/[^\r\n]*/,
	group: Lexer.SKIPPED,
});

export const HexColor = createToken({
	name: "HexColor",
	pattern: /#[0-9a-fA-F]{3,8}/,
});

export const Dimensions = createToken({
	name: "Dimensions",
	pattern: /\d+x\d+/,
});

export const Integer = createToken({
	name: "Integer",
	pattern: /\d+/,
});

export const Identifier = createToken({
	name: "Identifier",
	pattern: /[a-zA-Z_][a-zA-Z0-9_]*/,
});

export const Palette = createToken({
	name: "Palette",
	pattern: /palette/,
	longer_alt: Identifier,
});

export const Sprite = createToken({
	name: "Sprite",
	pattern: /sprite/,
	longer_alt: Identifier,
});

export const Fill = createToken({
	name: "Fill",
	pattern: /fill/,
	longer_alt: Identifier,
});

export const Rect = createToken({
	name: "Rect",
	pattern: /rect/,
	longer_alt: Identifier,
});

export const Pixel = createToken({
	name: "Pixel",
	pattern: /pixel/,
	longer_alt: Identifier,
});

export const Line = createToken({
	name: "Line",
	pattern: /line/,
	longer_alt: Identifier,
});

export const Circle = createToken({
	name: "Circle",
	pattern: /circle/,
	longer_alt: Identifier,
});

export const Flip = createToken({
	name: "Flip",
	pattern: /flip/,
	longer_alt: Identifier,
});

export const Mirror = createToken({
	name: "Mirror",
	pattern: /mirror/,
	longer_alt: Identifier,
});

export const Outline = createToken({
	name: "Outline",
	pattern: /outline/,
	longer_alt: Identifier,
});

export const Ellipse = createToken({
	name: "Ellipse",
	pattern: /ellipse/,
	longer_alt: Identifier,
});

export const Ring = createToken({
	name: "Ring",
	pattern: /ring/,
	longer_alt: Identifier,
});

export const Dot = createToken({ name: "Dot", pattern: /\./ });

export const Slash = createToken({ name: "Slash", pattern: /\// });

export const LBrace = createToken({ name: "LBrace", pattern: /\{/ });
export const RBrace = createToken({ name: "RBrace", pattern: /\}/ });
export const Equals = createToken({ name: "Equals", pattern: /=/ });
export const Comma = createToken({ name: "Comma", pattern: /,/ });

export const allTokens = [
	WhiteSpace,
	LineComment,
	HexColor,
	Dimensions,
	Integer,
	Palette,
	Sprite,
	Fill,
	Rect,
	Pixel,
	Line,
	Circle,
	Flip,
	Mirror,
	Outline,
	Ellipse,
	Ring,
	Identifier,
	Dot,
	Slash,
	LBrace,
	RBrace,
	Equals,
	Comma,
];

export const PixelLexer = new Lexer(allTokens, {
	positionTracking: "full",
	ensureOptimizations: true,
});
