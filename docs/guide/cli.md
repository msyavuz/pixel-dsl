# CLI usage

## Install

```bash
npm install -g @pixel-dsl/cli
# or run ad-hoc: npx @pixel-dsl/cli build ...
```

## Commands

```bash
pixel-dsl build <input.pix> -o <output.png> [options]
```

### Options

| Flag | Description | Default |
|---|---|---|
| `-o, --output <path>` | output PNG path (required) | — |
| `-s, --scale <n>` | nearest-neighbor upscale factor (positive integer) | `1` |
| `--sprite <name>` | sprite to render when the file declares multiple | first sprite |
| `-w, --watch` | rebuild whenever the input file changes (runs until interrupted) | off |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — PNG written |
| `1` | Compile/render error — diagnostic on stderr |
| `2` | Bad CLI flag |

### Examples

```bash
pixel-dsl build hero.pix -o hero.png --scale 16
pixel-dsl build sheet.pix --sprite enemy -o enemy.png --scale 4
pixel-dsl build hero.pix -o hero.png --scale 16 --watch
```

### `fmt`

```bash
pixel-dsl fmt <file.pix>... [--check]
```

Rewrites each file in canonical format (see the [grammar](./grammar.md#canonical-format)); files that are already canonical are not touched. Formatting is idempotent and never changes what a file renders.

| Flag | Description |
|---|---|
| `--check` | write nothing; list files that would change on stderr and exit `1` (for CI) |

Exits `1` on a parse error (diagnostic on stderr) or when `--check` finds a difference, otherwise `0`.

### `info`

```bash
pixel-dsl info <file.pix> [--json]
```

Summarises a file without writing a PNG: for each palette its name, entry count and swatch hex values; for each sprite its name, `WxH`, palette, body kind (`cells`, `ops`, `mixed`, `empty`), op count, the colours actually used, and the bounding box of non-transparent pixels. A sprite that fails to render still gets its static fields plus an `error` message. `--json` prints the same data as JSON. Exits `1` on a parse error.

```
$ pixel-dsl info hero.pix
palettes (1)
  nes: 4 entries  #000000 #ffffff #fcc9b9 #4a2c1a
sprites (1)
  hero: 8x8 palette=nes body=cells
    colours: #4a2c1a #fcc9b9 #000000
    bbox: 1,0 6,7
```

### Diagnostic format

```
<file>:<line>:<col>: <severity>[<code>]: <message>
  hint: <optional hint>
```

This format is stable — safe to parse from scripts.
