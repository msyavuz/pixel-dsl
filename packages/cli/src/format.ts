import type { Diagnostic } from "@pixel-dsl/core";

export function formatDiagnostic(d: Diagnostic, file?: string): string {
	const prefix = file
		? `${file}:${d.loc.line}:${d.loc.col}`
		: `${d.loc.line}:${d.loc.col}`;
	const head = `${prefix}: ${d.severity}[${d.code}]: ${d.message}`;
	return d.hint ? `${head}\n  hint: ${d.hint}` : head;
}

export function formatDiagnostics(
	diagnostics: Diagnostic[],
	file?: string,
): string {
	return diagnostics.map((d) => formatDiagnostic(d, file)).join("\n");
}

export function formatDiagnosticJson(d: Diagnostic, file: string): string {
	return JSON.stringify({
		file,
		line: d.loc.line,
		col: d.loc.col,
		severity: d.severity,
		code: d.code,
		message: d.message,
		hint: d.hint ?? null,
	});
}

export function emitDiagnostics(
	diagnostics: Diagnostic[],
	file: string,
	json: boolean,
): void {
	if (diagnostics.length === 0) return;
	if (json) {
		for (const d of diagnostics) {
			process.stdout.write(`${formatDiagnosticJson(d, file)}\n`);
		}
	} else {
		process.stderr.write(`${formatDiagnostics(diagnostics, file)}\n`);
	}
}
