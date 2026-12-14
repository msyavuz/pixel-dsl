#!/usr/bin/env bash
# Packs core/cli/lsp, installs the tarballs into fresh projects and checks them as a consumer would.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PACKS="$TMP/packs"
mkdir -p "$PACKS"

fail() { echo "FAIL: $*" >&2; exit 1; }
step() { echo "==> $*"; }

if [ -z "${SKIP_BUILD:-}" ]; then
	step "build"
	pnpm -r build >/dev/null
fi

step "pack"
for p in core cli lsp; do
	(cd "packages/$p" && pnpm pack --pack-destination "$PACKS" >/dev/null)
done
CORE_TGZ="$(ls "$PACKS"/pixel-dsl-core-*.tgz)"
CLI_TGZ="$(ls "$PACKS"/pixel-dsl-cli-*.tgz)"
LSP_TGZ="$(ls "$PACKS"/pixel-dsl-lsp-*.tgz)"

step "tarball contents"
for t in "$CORE_TGZ" "$CLI_TGZ" "$LSP_TGZ"; do
	list="$(tar -tf "$t")"
	bad="$(grep -E '\.test\.|/fixtures?/|/test/|tsbuildinfo|\.ts$' <<<"$list" | grep -v '\.d\.ts$' || true)"
	[ -z "$bad" ] || fail "$(basename "$t") ships files that should not be published:
$bad"
	grep -q '^package/LICENSE$' <<<"$list" || fail "$(basename "$t") has no LICENSE"
	grep -q 'workspace:' <<<"$(tar -xOf "$t" package/package.json)" && fail "$(basename "$t") package.json still has workspace: ranges"
done
grep -q '^package/dist/index.d.ts$' <<<"$(tar -tf "$CORE_TGZ")" || fail "core is missing dist/index.d.ts"
grep -q '^package/skill/pixel-dsl/SKILL.md$' <<<"$(tar -tf "$CLI_TGZ")" || fail "cli is missing the bundled skill"

step "publint"
for t in "$CORE_TGZ" "$CLI_TGZ" "$LSP_TGZ"; do
	pnpm exec publint --strict "$t" >/dev/null || fail "publint failed for $(basename "$t")"
done

# cli/lsp are bin-only (no main/exports), so attw has nothing to resolve there.
step "attw (core)"
pnpm exec attw --profile esm-only "$CORE_TGZ" >/dev/null || fail "attw failed for core"

install_into() {
	local dir="$1" type="$2"
	mkdir -p "$dir"
	(
		cd "$dir"
		npm init -y >/dev/null
		npm pkg set type="$type" >/dev/null
		npm install --no-audit --no-fund --silent "$CORE_TGZ" "$CLI_TGZ" "$LSP_TGZ"
	)
}

step "ESM consumer"
install_into "$TMP/esm" module
(
	cd "$TMP/esm"
	cat >check.mjs <<'JS'
import { parse, render, renderPixels, RenderError } from "@pixel-dsl/core";
const src = "palette p {\n  red r #ff0000\n}\nsprite dot 2x2 palette=p {\n  fill r\n}\n";
const { ast, errors } = parse(src);
if (errors.length || !ast) throw new Error("parse failed: " + JSON.stringify(errors));
const png = render(ast);
if (!(png instanceof Uint8Array) || png[1] !== 0x50) throw new Error("render did not return a PNG");
const px = renderPixels(ast);
if (px.width !== 2 || px.height !== 2) throw new Error("unexpected renderPixels size");
if (typeof RenderError !== "function") throw new Error("RenderError not exported");
JS
	node check.mjs
	[ "$(npx pixel-dsl --version)" = "$(node -p "require('$ROOT/packages/cli/package.json').version")" ] ||
		fail "pixel-dsl --version does not match cli package.json"
	[ -x node_modules/.bin/pixel-dsl-lsp ] || fail "pixel-dsl-lsp bin not linked"
)

step "CJS consumer"
install_into "$TMP/cjs" commonjs
(
	cd "$TMP/cjs"
	out="$(node -e 'const c=require("@pixel-dsl/core"); if(typeof c.parse!=="function") process.exit(3)' 2>&1)" && rc=0 || rc=$?
	if [ "$rc" -ne 0 ]; then
		grep -q 'ERR_REQUIRE_ESM' <<<"$out" || fail "require() failed without ERR_REQUIRE_ESM:
$out"
		echo "    require() fails with ERR_REQUIRE_ESM (Node $(node -v))"
	else
		echo "    require() works via require(esm) (Node $(node -v))"
	fi
	node -e 'import("@pixel-dsl/core").then(m=>{if(typeof m.parse!=="function")process.exit(1)})' ||
		fail "dynamic import() from CJS failed"
)

step "TypeScript consumer"
(
	cd "$TMP/esm"
	cat >consumer.ts <<'TS'
import {
	type Diagnostic,
	parse,
	type Program,
	RenderError,
	renderPixels,
} from "@pixel-dsl/core";

type Rendered = ReturnType<typeof renderPixels>;
declare const d: Diagnostic;
declare const p: Program;
declare const r: Rendered;
declare const e: RenderError;
export { d, e, p, parse, r };
TS
	for res in node16 nodenext bundler; do
		mod=nodenext
		[ "$res" = bundler ] && mod=esnext
		[ "$res" = node16 ] && mod=node16
		"$ROOT/node_modules/.bin/tsc" --noEmit --strict --target es2022 --module "$mod" \
			--moduleResolution "$res" --types node --typeRoots "$ROOT/node_modules/@types" \
			consumer.ts || fail "tsc failed under moduleResolution=$res"
	done
	if node -e 'import("@pixel-dsl/core/dist/visitor.js")' 2>/dev/null; then
		fail "deep import of internal dist/visitor.js is not blocked by exports"
	fi
)

echo "OK"
