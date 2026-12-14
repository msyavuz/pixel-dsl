import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const serverPath = join(import.meta.dirname, "../dist/server.js");

interface Msg {
	id?: number;
	method?: string;
	params?: Record<string, unknown>;
	result?: Record<string, unknown> &
		unknown[] & {
			contents?: { value: string };
			capabilities?: Record<string, unknown>;
		};
	error?: { code: number; message: string };
}

class Client {
	private buf = Buffer.alloc(0);
	private seen: Msg[] = [];
	private waiters: Array<() => void> = [];
	private nextId = 1;

	constructor(private proc: ChildProcess) {
		proc.stdout?.on("data", (chunk: Buffer) => {
			this.buf = Buffer.concat([this.buf, chunk]);
			this.drain();
		});
	}

	private drain(): void {
		for (;;) {
			const sep = this.buf.indexOf("\r\n\r\n");
			if (sep < 0) return;
			const len = Number(
				/Content-Length: (\d+)/i.exec(this.buf.toString("ascii", 0, sep))?.[1],
			);
			const start = sep + 4;
			if (this.buf.length < start + len) return;
			this.seen.push(JSON.parse(this.buf.toString("utf8", start, start + len)));
			this.buf = this.buf.subarray(start + len);
			for (const w of this.waiters.splice(0)) w();
		}
	}

	private send(msg: object): void {
		const body = JSON.stringify({ jsonrpc: "2.0", ...msg });
		this.proc.stdin?.write(
			`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
		);
	}

	notify(method: string, params?: object): void {
		this.send({ method, params });
	}

	async waitFor(pred: (m: Msg) => boolean, timeoutMs = 10_000): Promise<Msg> {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			const idx = this.seen.findIndex(pred);
			if (idx >= 0) return this.seen.splice(idx, 1)[0];
			const left = deadline - Date.now();
			if (left <= 0) throw new Error("timed out waiting for message");
			await new Promise<void>((resolve) => {
				const t = setTimeout(resolve, left);
				this.waiters.push(() => {
					clearTimeout(t);
					resolve();
				});
			});
		}
	}

	request(method: string, params?: object): Promise<Msg> {
		const id = this.nextId++;
		this.send({ id, method, params });
		return this.waitFor((m) => m.id === id && m.method === undefined);
	}
}

const uri = "file:///t.pix";
const diagsFor = (c: Client) =>
	c.waitFor((m) => m.method === "textDocument/publishDiagnostics");

describe("language server over stdio", () => {
	let proc: ChildProcess;
	let client: Client;

	beforeAll(() => {
		if (!existsSync(serverPath)) {
			throw new Error(`${serverPath} missing; run \`pnpm -r build\` first`);
		}
		proc = spawn(process.execPath, [serverPath, "--stdio"], {
			stdio: ["pipe", "pipe", "inherit"],
		});
		client = new Client(proc);
	});

	afterAll(() => {
		proc?.kill();
	});

	it("advertises only sync, hover and completion", async () => {
		const res = await client.request("initialize", {
			processId: null,
			rootUri: null,
			capabilities: {},
		});
		const caps = res.result.capabilities;
		expect(caps.hoverProvider).toBe(true);
		expect(caps.completionProvider).toEqual({ resolveProvider: false });
		expect(caps.textDocumentSync).toBeDefined();
		for (const k of [
			"definitionProvider",
			"renameProvider",
			"documentSymbolProvider",
		]) {
			expect(caps[k], k).toBeUndefined();
		}
		client.notify("initialized", {});
	});

	it("publishes diagnostics on open and again on change", async () => {
		client.notify("textDocument/didOpen", {
			textDocument: {
				uri,
				languageId: "pixel-dsl",
				version: 1,
				text: "palette p { black k #000 }\nsprite s 1x1 palette=p { z }\n",
			},
		});
		const opened = await diagsFor(client);
		expect(opened.params.uri).toBe(uri);
		expect(
			opened.params.diagnostics.map((d: { code: string }) => d.code),
		).toEqual(["render.unknown_palette_ref"]);

		const duplicate = await diagsFor(client);
		expect(duplicate.params?.diagnostics).toEqual(opened.params?.diagnostics);

		client.notify("textDocument/didChange", {
			textDocument: { uri, version: 2 },
			contentChanges: [
				{
					range: {
						start: { line: 1, character: 25 },
						end: { line: 1, character: 26 },
					},
					text: "k",
				},
			],
		});
		const changed = await diagsFor(client);
		expect(changed.params.diagnostics).toEqual([]);
	});

	it("answers hover and completion", async () => {
		const hover = await client.request("textDocument/hover", {
			textDocument: { uri },
			position: { line: 0, character: 2 },
		});
		expect(hover.result.contents.value).toContain("palette");

		const onShort = await client.request("textDocument/hover", {
			textDocument: { uri },
			position: { line: 1, character: 25 },
		});
		expect(onShort.result).toBeNull();

		const completion = await client.request("textDocument/completion", {
			textDocument: { uri },
			position: { line: 1, character: 25 },
		});
		const labels = completion.result.map((i: { label: string }) => i.label);
		expect(labels).toContain("k");
		expect(labels).toContain("flip");
	});

	it("rejects definition and rename as unhandled", async () => {
		const params = {
			textDocument: { uri },
			position: { line: 1, character: 21 },
		};
		const def = await client.request("textDocument/definition", params);
		expect(def.error?.code).toBe(-32601);
		const ren = await client.request("textDocument/rename", {
			...params,
			newName: "q",
		});
		expect(ren.error?.code).toBe(-32601);
	});

	it("shuts down cleanly", async () => {
		const res = await client.request("shutdown");
		expect(res.result).toBeNull();
		const exited = new Promise<number | null>((resolve) =>
			proc.once("exit", resolve),
		);
		client.notify("exit");
		expect(await exited).toBe(0);
	});
});
