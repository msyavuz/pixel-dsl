import type { IToken } from "chevrotain";
import type { Diagnostic } from "./errors.js";
import { parse } from "./index.js";
import {
	Circle,
	Comma,
	Fill,
	Flip,
	LBrace,
	Line,
	Palette,
	Pixel,
	PixelLexer,
	RBrace,
	Rect,
	Slash,
} from "./tokens.js";

interface OutLine {
	indent: number;
	text: string;
	cols?: string[];
	trail: string[];
}

const OP_ARITY = new Map<unknown, number>([
	[Fill, 2],
	[Rect, 8],
	[Pixel, 5],
	[Line, 8],
	[Circle, 6],
	[Flip, 2],
]);

export function format(source: string): {
	text?: string;
	errors: Diagnostic[];
} {
	const { errors } = parse(source);
	if (errors.length > 0) return { errors };
	return { text: print(source), errors: [] };
}

function print(source: string): string {
	const lex = PixelLexer.tokenize(source);
	const items: IToken[] = [...lex.tokens, ...(lex.groups.comments ?? [])].sort(
		(a, b) => a.startOffset - b.startOffset,
	);
	const isComment = (t: IToken) => t.image.startsWith("//");

	const out: OutLine[] = [];
	let j = 0;
	let lastReal: IToken | undefined;
	let topLast = "none" as "none" | "comment" | "decl";
	let lastTopCommentEnd = 0;

	const push = (indent: number, text: string, cols?: string[]): OutLine => {
		const l: OutLine = { indent, text, cols, trail: [] };
		out.push(l);
		return l;
	};
	const isTrailing = (c: IToken) =>
		lastReal !== undefined && lastReal.endLine === c.startLine;

	const skipComments = (indent: number, top: boolean) => {
		while (j < items.length && isComment(items[j])) {
			const c = items[j++];
			const text = c.image.trimEnd();
			if (isTrailing(c) && out.length > 0) {
				out[out.length - 1].trail.push(text);
				continue;
			}
			if (top) {
				if (
					out.length > 0 &&
					(topLast === "decl" ||
						(topLast === "comment" &&
							(c.startLine ?? 0) - lastTopCommentEnd > 1))
				) {
					push(0, "");
				}
				topLast = "comment";
				lastTopCommentEnd = c.endLine ?? 0;
			}
			push(indent, text);
		}
	};

	// Reads n real tokens; comments met on the way are diverted to the statement.
	const readStmt = (
		n: number,
		stop?: (t: IToken) => boolean,
	): { toks: IToken[]; own: string[]; trail: string[] } => {
		const toks: IToken[] = [];
		const own: string[] = [];
		const trail: string[] = [];
		while (j < items.length && (stop ? true : toks.length < n)) {
			const t = items[j++];
			if (isComment(t)) {
				(isTrailing(t) ? trail : own).push(t.image.trimEnd());
				continue;
			}
			toks.push(t);
			lastReal = t;
			if (stop?.(t)) break;
		}
		return { toks, own, trail };
	};

	const emitStmt = (
		indent: number,
		text: string,
		s: { own: string[]; trail: string[] },
		cols?: string[],
	) => {
		for (const c of s.own) push(indent, c);
		const l = push(indent, text, cols);
		l.trail.push(...s.trail);
	};

	while (true) {
		skipComments(0, true);
		if (j >= items.length) break;
		const kw = items[j];

		if (out.length > 0) {
			const prev = out[out.length - 1];
			const adjacentComment =
				topLast === "comment" &&
				prev.text !== "" &&
				(kw.startLine ?? 0) - lastTopCommentEnd <= 1;
			if (!adjacentComment) push(0, "");
		}
		topLast = "decl";

		if (kw.tokenType === Palette) {
			const h = readStmt(0, (t) => t.tokenType === LBrace);
			emitStmt(0, `palette ${h.toks[1].image} {`, h);
			const start = out.length;
			while (true) {
				skipComments(1, false);
				if (items[j].tokenType === RBrace) break;
				const e = readStmt(3);
				emitStmt(
					1,
					"",
					e,
					e.toks.map((t) => t.image),
				);
			}
			const rows = out.slice(start).filter((l) => l.cols);
			const w0 = Math.max(0, ...rows.map((l) => l.cols?.[0].length ?? 0));
			const w1 = Math.max(0, ...rows.map((l) => l.cols?.[1].length ?? 0));
			for (const l of rows) {
				const [a, b, c] = l.cols as string[];
				l.text = `${a.padEnd(w0)} ${b.padEnd(w1)} ${c}`;
			}
			closeBrace();
			continue;
		}

		// sprite
		const h = readStmt(0, (t) => t.tokenType === LBrace);
		const [, name, dims, , , pal] = h.toks;
		const palPart = h.toks.length > 4 ? ` palette=${pal.image}` : "";
		emitStmt(0, `sprite ${name.image} ${dims.image}${palPart} {`, h);
		const width = Number.parseInt(dims.image.split("x")[0], 10);
		let run: string[] = [];
		const flush = () => {
			for (let i = 0; i < run.length; i += width) {
				push(1, run.slice(i, i + width).join(" "));
			}
			run = [];
		};
		while (true) {
			// Comments flush the grid run first so ordering is preserved.
			if (isComment(items[j])) {
				flush();
				skipComments(1, false);
				continue;
			}
			const t = items[j];
			if (t.tokenType === RBrace) break;
			if (t.tokenType === Slash) {
				j++;
				lastReal = t;
				continue;
			}
			const arity = OP_ARITY.get(t.tokenType);
			if (arity === undefined) {
				j++;
				lastReal = t;
				run.push(t.image);
				continue;
			}
			flush();
			const s = readStmt(arity);
			emitStmt(1, opText(s.toks), s);
		}
		flush();
		closeBrace();
	}

	function closeBrace() {
		const r = items[j++];
		lastReal = r;
		push(0, "}");
	}

	if (out.length === 0) return "";
	return `${out
		.map((l) => {
			const body = l.text + (l.trail.length ? ` ${l.trail.join(" ")}` : "");
			return body === "" ? "" : "  ".repeat(l.indent) + body;
		})
		.join("\n")}\n`;
}

function opText(toks: IToken[]): string {
	let s = toks[0].image;
	for (let i = 1; i < toks.length; i++) {
		const t = toks[i];
		const glue = t.tokenType === Comma || toks[i - 1].tokenType === Comma;
		s += (glue ? "" : " ") + t.image;
	}
	return s;
}
