# CLI usage

## Install

```bash
npm install -g @pixel-dsl/cli
# or run ad-hoc: npx @pixel-dsl/cli build ...
```

## Commands

```bash
pixel-dsl build <input.pix> -o <output.png|svg|gif> [options]
```

### Options

| Flag | Description | Default |
|---|---|---|
| `-o, --output <path>` | output path; format inferred from `.png`, `.svg` or `.gif` (required) | — |
| `-s, --scale <n>` | upscale factor (positive integer); for SVG scales `width`/`height` | `1` |
| `--sprite <name>` | sprite to render (PNG/SVG) when the file declares multiple | first sprite |
| `--sheet [layout]` | pack all sprites into one PNG plus a `.json` atlas; `horizontal` (default) or `grid:N` | off |
| `--fps <n>` | GIF frames per second (positive integer) | `8` |
| `-w, --watch` | rebuild whenever the input file changes (runs until interrupted) | off |

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — output written |
| `1` | Compile/render error — diagnostic on stderr |
| `2` | Bad CLI flag or unknown output extension |

### Examples

```bash
pixel-dsl build hero.pix -o hero.png --scale 16
pixel-dsl build sheet.pix --sprite enemy -o enemy.png --scale 4
pixel-dsl build hero.pix -o hero.png --scale 16 --watch
```

### SVG

`-o x.svg` emits one `<rect>` per horizontal run of the same colour, with `shape-rendering="crispEdges"`. The `viewBox` stays in sprite units; `--scale` multiplies `width`/`height`, so the file stays crisp at any size. Output is deterministic (row-major, no timestamps). Transparent runs are skipped; partial alpha becomes `fill-opacity`.

### Spritesheet and atlas

```bash
pixel-dsl build sprites.pix -o sprites.png --sheet          # one row
pixel-dsl build sprites.pix -o sprites.png --sheet=grid:4   # 4 columns
```

Writes the sheet to `sprites.png` and an Aseprite-style atlas to `sprites.json` (same path, `.json` extension). `--sheet` needs a `.png` output and honours `--scale`.

```json
{
  "frames": [
    { "name": "idle", "x": 0, "y": 0, "w": 16, "h": 16 },
    { "name": "jump", "x": 16, "y": 0, "w": 16, "h": 16 }
  ]
}
```

### Animated GIF

```bash
pixel-dsl build walk.pix -o walk.gif --fps 12
```

Cycles every sprite in declaration order, looping forever. Smaller sprites are padded with transparency to the largest. GIF holds at most 255 colours plus transparency (alpha below 128 is transparent, otherwise opaque); more colours is an error.

### Diagnostic format

```
<file>:<line>:<col>: <severity>[<code>]: <message>
  hint: <optional hint>
```

This format is stable — safe to parse from scripts.
