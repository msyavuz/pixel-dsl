// Each published package ships its own LICENSE in the npm tarball; npm does not
// pick up the monorepo root one. Keep the copies byte-identical to the root.
import { readFileSync } from "node:fs";

const PACKAGES = ["core", "cli", "lsp"];
const root = readFileSync("LICENSE", "utf8");
const stale = PACKAGES.filter(
	(p) => readFileSync(`packages/${p}/LICENSE`, "utf8") !== root,
);

if (stale.length > 0) {
	console.error(
		`LICENSE out of sync with root: ${stale.map((p) => `packages/${p}`).join(", ")}\n` +
			"Run: for p in core cli lsp; do cp LICENSE packages/$p/LICENSE; done",
	);
	process.exit(1);
}
