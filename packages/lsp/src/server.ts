#!/usr/bin/env node
import {
	createConnection,
	ProposedFeatures,
	TextDocumentSyncKind,
	TextDocuments,
	// `.js` is required: vscode-languageserver has no `exports` map, so the
	// `/node` subpath only resolves under ESM with the explicit extension.
} from "vscode-languageserver/node.js";
import { TextDocument } from "vscode-languageserver-textdocument";
import {
	computeCompletions,
	computeDefinition,
	computeDiagnostics,
	computeHover,
} from "./features.js";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

connection.onInitialize(() => ({
	capabilities: {
		textDocumentSync: TextDocumentSyncKind.Incremental,
		hoverProvider: true,
		definitionProvider: true,
		completionProvider: { resolveProvider: false },
	},
}));

function validate(doc: TextDocument): void {
	connection.sendDiagnostics({
		uri: doc.uri,
		diagnostics: computeDiagnostics(doc.getText()),
	});
}

documents.onDidOpen((e) => validate(e.document));
documents.onDidChangeContent((e) => validate(e.document));

connection.onHover((params) => {
	const doc = documents.get(params.textDocument.uri);
	return doc ? computeHover(doc.getText(), params.position) : null;
});

connection.onCompletion((params) => {
	const doc = documents.get(params.textDocument.uri);
	return doc ? computeCompletions(doc.getText(), params.position) : [];
});

connection.onDefinition((params) => {
	const doc = documents.get(params.textDocument.uri);
	return doc
		? computeDefinition(doc.getText(), params.position, doc.uri)
		: null;
});

documents.listen(connection);
connection.listen();
