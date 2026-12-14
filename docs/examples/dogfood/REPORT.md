# LLM-authoring dogfood report

Ten sprites authored from `packages/cli/skill/pixel-dsl/SKILL.md` and
`pixel-dsl --help` only (CLI 0.3.1), no parser/renderer source reading. Each was
rendered at `--scale 16` (12 for the 64x40 and 32x32 ones) and viewed. The
committed PNGs are scale 1 and can serve as goldens. Re-rendering is
byte-identical.

Sprite 8 is two 32x16 sprites (`walk_a`, `walk_b`) in one file, rendered with
`--sprite` to `08-walk-a.png` / `08-walk-b.png`.

## Setup friction

- On Node 20.19 every command crashes at startup: `TypeError: Object.groupBy is
  not a function` (thrown inside chevrotain). Neither `package.json` nor the skill
  declares a Node requirement. I polyfilled it with `node -r` to continue.
- The skill says to run `pixel-dsl`; in a worktree there is no global install, and
  the bin is `dist/index.js` (not `dist/bin.js`).

## Per-sprite log

| # | Sprite | Attempts |
|---|---|---|
| 1 | checkerboard 8x8 | 1 |
| 2 | heart 16x16 | 2 |
| 3 | ring 16x16 | 2 |
| 4 | smiley 16x16 | 2 |
| 5 | tree 32x32 | 1 |
| 6 | house 24x24 | 2 |
| 7 | sword 16x16 | 3 |
| 8 | walk cycle 2x 32x16 | 1 |
| 9 | avatar 32x32 | 3 |
| 10 | landscape 64x40 | 3 |

### 1. Checkerboard (1 attempt)
Used a cell grid (64 tokens), the one case where the grid is natural.
- Confusing: nothing. Skill says "prefer ops", but ops are worse here (32 `rect`s or
  `pixel`s).
- Wished: `repeat`/stride fill (`checker 0,0 7,7 d l`), or tiling.
- Diagnostics: n/a.

### 2. Heart (2 attempts)
Attempt 1: two `circle`s + `line`s for the lobes and point. Result had one-pixel
spikes on top of each lobe and notched sides. Rewrote as stacked per-row `rect`s.
- Confusing: `circle` is a pure `dx²+dy²<=r²` disc, so it grows 1px nubs at the four
  cardinal points (see 3). Nothing in the skill warns about this.
- Wished: `ellipse`, `triangle`/`polygon` fill, mirror (draw left half only).
- The final heart is 11 rect rows, all hand-mirrored.

### 3. Ring, 2px stroke (2 attempts)
The skill's own worked example (`circle 8,8 7` then `circle 8,8 4 .`) renders with
spikes at top/bottom/left/right, a stroke that is 1px on diagonals and 2-3px at
the cardinals, and a hole that is off-centre: on a 16 canvas the disc spans 1..15
with centre 8. Integer centres cannot be the true centre (7.5) of an even-sized
canvas. Final version is hand-built stacked rects plus `.` carving.
- Wished: `ring cx,cy r_outer r_inner V` or `stroke` on circle; `circle` with a
  half-pixel centre / radius (`7.5` is a parse error); a pixel-art-style circle.
- Skill: the ring example is the headline example and it does not produce a
  clean ring at the size it uses.

### 4. Smiley (2 attempts)
Attempt 1 used `circle 8,8 7` (spiky, off-centre, see 3). Reused the ring's outer
rect stack for the face; eyes written twice (`rect 4,4 5,7` / `rect 10,4 11,7`),
mouth by hand. Symmetry is by arithmetic (`x -> 15-x`), which I had to do for
every op.
- Wished: mirror/symmetrize (`mirror h` that draws the reflection *in addition*),
  sprite reuse (shared disc), variables.
- Skill: correctly says `flip` does not symmetrize; the missing feature is the
  one the skill tells you to emulate by hand.

### 5. Tree (1 attempt)
Layered canopy of overlapping rects, shaded by painting dark, mid, light bottom
to top. Trunk with a darker left edge. Clean on first try.
- Wished: `ellipse` for a round canopy, `outline`.

### 6. House (2 attempts)
Roof triangle as stepped rects (14 ops). First render had a stray darker pixel
patch in the roof apex and an off-looking window pane; fixed by deleting ops.
- Wished: `triangle`/polygon, outline rect (window frame = `rect` + inset `rect`,
  four ops for what is one), sprite reuse (two identical windows).
- Diagnostics: none needed; all bugs were visual.

### 7. Sword at 45° (3 attempts)
`line` is 1px, so blade width needs two adjacent lines, and they must be offset on
the right axis (`x+y = c` vs `c+1`) or the stair-steps do not line up. First two
attempts had ragged blades and a guard that did not cross the blade. Final version
solved it by reasoning about `x+y` and `x-y` constants.
- Wished: thick `line` (`line ... V width`), rotation, sprite reuse + rotate.
- Skill: nothing about line thickness or how Bresenham diagonals pair up.

### 8. Walk cycle (1 attempt)
Two sprites in one file, `--sprite walk_a|walk_b` works as documented, a 32x16
frame holds a ~10px figure so most of the canvas is blank. The head, torso and
arms are copy-pasted between frames; only legs differ.
- Wished: sprite reuse (`include walk_a` / `base`), variables for palette and
  offsets.
- Diagnostics: `--sprite nope` gives a good error with a hint listing sprites.
  Duplicate sprite names are silently accepted (exit 0; see Bugs).

### 9. Avatar with outline and shading (3 attempts)
- Attempt 1 failed to parse: I named a palette entry `line` (`line o #1b1b2f`).
  Error: `parse.unexpected: Expecting token of type --> RBrace <-- but found -->
  'line'` at the entry, which says nothing about reserved words.
- Attempt 2 used alpha overlays for shading as the skill suggests ("partial alpha
  tints what's below"). Rendered result: the shaded area turned light grey. Alpha
  ops **replace** the pixel, they do not blend (probe: `rect` red then `pixel
  #00000080` gives RGBA `0,0,0,128`). The skill is wrong.
- Attempt 3: opaque darker shades for shading; alpha only for the ground shadow
  under the avatar (semi-transparent over transparent works).
- Outline is done by painting a bigger dark shape, then the fill one pixel in,
  and re-drawing for every part (head, neck, torso).
- Wished: `outline` modifier or rect with stroke, real alpha compositing (or a
  documented `blend`), `ellipse`, mirror, variables for shared colours.

### 10. Landscape, 64x40, gradient sky (3 attempts)
Palette of 19 entries, 8 sky bands as `rect` rows.
- Attempt 1: mountains as `line` triangles are outlines only, not filled; they
  also drew through the sun. Rewrote as per-row `rect`s.
- Attempt 2 failed: triangle rows at the left edge need negative x
  (`rect -3,20 5,20`). `-` is a lexer error: `lex.unknown_char: unexpected
  character: ->-<-`. The skill says out-of-bounds is silently clipped, but only
  the high side can be expressed. Clamped in a generator script.
- I generated the triangles with a Python loop. A user without scripting ability
  would hand-write ~70 ops.
- Wished: `gradient` (vertical, N steps between two colours) or dither, polygon
  fill, `repeat`, variables, negative coordinates, sprite reuse for the two pines.

## Cross-cutting diagnostics notes

- Good: `render.no_palette` and `render.unknown_sprite` are precise and give
  hints; line:col is correct.
- Weak: parse errors mention token types (`RBrace`, `Identifier`) with `-->  <--`
  chevrotain formatting, no mention of reserved words or expected op names.
- Weak: `lex.unknown_char` for `-5` and for bad hex like `#zz`
  (the skill's example shows `palette.invalid_hex` for `#abcde`, but a non-hex
  char falls to the lexer error).
- Weak: empty ops body (`sprite s 2x1 {}`) reports `render.cell_count_mismatch:
  declares 2 cells but has 0`, which is cell-grid language for an ops sprite.
- Missing flag `-o` exits 1, skill says flag errors exit 2.

## Findings

### Bugs
- CLI crashes on Node 20 (`Object.groupBy`); add `engines` and a startup check.
- Palette long names that equal op keywords (`line`, `rect`, `fill`, ...) give an
  opaque parse error; allow them or report "reserved word".
- Duplicate sprite names are accepted silently.
- `circle` renders with 1px nubs and cannot be centred on even canvases.
- Negative coordinates are a lexer error although the skill promises clipping.
- Empty ops body reports `cell_count_mismatch`.
- Missing `-o` exits 1 instead of the documented 2.

### Skill/doc fixes
- "Partial alpha tints what's below" is false: ops replace pixels.
- Ring example does not produce a clean 2px ring; show a working recipe.
- Document reserved words, no negative numbers, and line thinness.
- Add a Node version requirement; fix the `dist/bin.js` vs `index.js` confusion.
- Document `--sprite` with multiple sprites and exit-code behaviour for `-o`.

### Language gaps (ranked by how often I wanted them)
1. Mirror/symmetrize op (2, 4, 6, 8, 9; every symmetric sprite hand-mirrored)
2. Filled polygon/triangle (2, 6, 10)
3. Ellipse / proper pixel circle and ring stroke (2, 3, 4, 5, 9)
4. Sprite reuse / include (4, 6, 8, 10)
5. Variables / constants (4, 8, 9, 10)
6. Repeat / loop (1, 10)
7. Outline rect / outline modifier (6, 9)
8. Gradient (10)
9. Real alpha blending (9)
10. Line thickness (7)
