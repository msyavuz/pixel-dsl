---
outline: false
---

# Docs vs implementation audit

Produced by ticket #7. `pnpm check:docs` (`scripts/check-docs.ts`, runs in CI after Build) compiles every ```` ```pix ```` block and runs every `pixel-dsl build` line in the guides, READMEs, examples page and `SKILL.md`. Findings that a script can catch are in its `KNOWN` list; the rest are behavioural and were reproduced by hand.

Skips (documented in the script output): syntax templates with placeholders and the elided grid in `examples/index.md` (`<!-- check-docs: skip ... -->`), `--watch` lines (never exit), `<input.pix>` placeholders.

## Findings

Rec = which side to change. Doc fixes are cheap; code fixes change behaviour.

| ID | Where | Claim vs actual | Rec | Proposed ticket |
|---|---|---|---|---|
| F1 | shape-ops.md "Alpha in hex", SKILL.md "Alpha works in hex" | "partial alpha tints what's beneath". Actual: pixels are overwritten, no blending. `fill #ff0000` then `fill #00000080` gives `0,0,0,128`, not a dark red. | Doc now; blending is a separate feature | Docs: say partial alpha replaces the pixel (no compositing) |
| F2 | grammar.md, shape-ops.md, SKILL.md "out of bounds ... silently clipped" | True for positive overflow (rect/line/circle/pixel clip). Negative coordinates cannot be written: `Integer` has no sign, `pixel -1,0 #fff` fails with `lex.unknown_char` at the `-`. So the "negative coords clipped" case is a lex error, and `render.bad_radius` is unreachable. | Doc (say "past the right/bottom edge; negatives aren't supported"); or code if off-canvas shapes are wanted | Docs: clarify clipping applies to coordinates ≥ W/H only; or Feature: signed integers in coordinates |
| F3 | README.md and docs "library" snippet `if (ast) { render(...) }`; core README says errors are `Diagnostic[]` | `parse()` returns a non-null `ast` when only lex errors occur (`pixel -1,0 #fff` → `ast` set, `errors=[lex.unknown_char]`). The `-` is dropped and the sprite renders with the wrong coordinate (pixel lands at x=1). Parser errors return `ast: null`, lex errors don't. getting-started/core README check `errors.length === 0`; root README and docs don't. | Code: return `ast: null` when any lex error exists | Fix: `parse()` should return null ast on lexing errors |
| F4 | cli.md, cli README "Exit 1 = compile/render error, diagnostic on stderr" | Missing input file: uncaught `ENOENT` stack trace (exit 1 only because Node's uncaught-exception code is 1). Same for unwritable `-o` dir. No `file:line:col` diagnostic. | Code | Fix: CLI should report unreadable input / unwritable output cleanly |
| F5 | cli.md, cli README, SKILL.md "2 = bad CLI flag" | Missing `-o` (commander `requiredOption`) and unknown flags exit **1**; only the `--scale` and unknown-target checks exit 2. | Code (route commander errors to exit 2); doc alternative | Fix: CLI usage errors exit 2 as documented |
| F6 | cli.md "`--scale <n>` positive integer" | `-s 1.5` and `-s 2abc` are accepted (`parseInt`) and render at scale 1/2, exit 0. `-s 0`, `-s abc` correctly exit 2. | Code | Fix: reject non-integer `--scale` strings |
| F7 | grammar.md, SKILL.md, cli.md diagnostic example | Example `foo.pix:3:11: ... Invalid hex color `#abcde`.` Real output: `foo.pix:1:13: error[palette.invalid_hex]: Invalid hex color `#abcde`. Expected #rgb, #rgba, #rrggbb, or #rrggbbaa.` plus the hint. Format itself matches `format.ts`. Lex messages are raw Chevrotain text (`unexpected character: ->-<- at offset: 21, skipped 1 characters.`). | Doc | Docs: use a real diagnostic in the examples |
| F8 | packages/core/README.md API table | Table lists 4 exports. `index.ts` also exports `Diagnostic`, `RenderOpts`, `RenderedImage`, `parseHex`, `resolvePalette`, `resolveProgramPalettes`, `Rgba`, `ResolvedPalette` and all AST types. The visitor, lexer and parser are **not** exported (the README doesn't claim they are). `Diagnostic` shape matches `errors.ts` (`code, severity, message, loc{line,col}, hint?`). | Doc | Docs: complete core README API table |
| F9 | README.md "Packages" table | Lists core and cli only; `@pixel-dsl/lsp` (published), tree-sitter grammar and the playground are missing. | Doc | Docs: add lsp / tree-sitter / playground to README package table |
| F10 | docs/examples/index.md "Cell grid vs ops" | Ops snippet uses `palette=flag` but the page never declares `flag`; copy-pasting gives `render.unknown_palette`. The cell-grid snippet is elided. "Same output" can't be checked from the page. (Marked known in the script.) | Doc | Docs: show the `flag` palette and full grid in examples page |
| F11 | cli README / `skill` | `skill print agents` prints the bare body; the `BEGIN/END` markers are added only by `install`. `skill install claude --force` over an existing file prints `created` rather than `updated`. "already installed" goes to stderr with exit 0. | Doc note (print) / code (message) | Fix: `skill install --force` should report "updated"; document that `print` has no markers |

### Smaller notes (no ticket proposed)

- `render.ts` `pickPalette` has a dead ternary (`size === 1 ? first : first`); behaviour is "first declared palette", as documented.
- `/` between cells is ignored entirely, including row length: `r r / r r r` is accepted for 2x2 if the total count is right. Matches "ignored"; a row-validation feature would be new.
- A sprite may reference a palette declared after it. Matches "any order".

## Verified OK

- Out-of-bounds positive coords clipped for `pixel`, `rect`, `line`, `circle`; grid overflow gives `render.cell_count_mismatch`.
- Default palette is the first declared one (two palettes, unbound sprite uses the first).
- Hex forms `#rgb/#rgba/#rrggbb/#rrggbbaa` work; 5- and 7-digit hex give `palette.invalid_hex`; duplicate short/long give `palette.duplicate_short` / `palette.duplicate_long`; bad `flip` axis gives `render.bad_axis`.
- Diagnostic line format matches `format.ts`; exit 0 on success, 1 on diagnostics (incl. `--sprite` unknown → `render.unknown_sprite`), 2 on bad `--scale` and unknown skill target.
- Option tables in cli.md, cli README and SKILL.md match `pixel-dsl build --help` (flags, defaults). `skill install|print` targets (`claude`, `agents`) match `--help`.
- `SKILL.md` frontmatter: only `name` (`pixel-dsl`, matches directory, valid charset, 9 chars) and `description` (418 chars folded, limit 1024).
- `skill install agents` run three times: one BEGIN/END pair, first run `created`, later runs `updated`; content before and after the block survives; no frontmatter in the output. `install claude` is byte-identical to the bundled file and refuses to overwrite without `--force`.
- All `docs/public/sprites/*.png` and `logo.png` are byte-identical to a fresh render of `examples/*.pix` with the scales in `scripts/render-examples.sh`.
- LSP README: diagnostics, hover, completion and the `pixel-dsl-lsp` bin all exist.
