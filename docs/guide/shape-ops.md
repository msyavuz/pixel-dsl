# Shape ops

For anything beyond a few cells, the cell grid gets unwieldy. Shape ops let you describe a sprite as composable shapes — much friendlier for humans *and* LLMs.

A sprite body is **either** a cell grid **or** a sequence of ops, not both. Ops paint in order onto a transparent base; later ops overwrite earlier ones. Out-of-bounds coordinates are silently clipped.

## `fill V`

Fill the whole sprite with one value.

```pix
sprite bg 16x16 { fill #2a6dba }
```

## `rect X,Y X,Y V`

Filled rectangle, inclusive of both corners.

```pix
sprite plank 32x4 {
  fill #7a4220
  rect 0,0 31,0 #4a2812   // shadow top edge
  rect 0,3 31,3 #4a2812   // shadow bottom edge
}
```

## `pixel X,Y V`

A single pixel — used for highlights, eyes, accents.

```pix
sprite eyes 16x4 {
  fill .
  pixel 4,1 #000
  pixel 11,1 #000
}
```

## `line X,Y X,Y V`

Bresenham line, 1 pixel thick. Works at any angle.

```pix
sprite cross 16x16 {
  fill .
  line 0,0 15,15 #fff
  line 15,0 0,15 #fff
}
```

## `circle CX,CY R V`

Filled disc.

```pix
sprite sun 32x32 {
  fill #87ceeb
  circle 16,16 8 #ffd700
}
```

## `ellipse CX,CY RX,RY V`

Filled ellipse centred on pixel `(CX,CY)` with horizontal radius `RX` and vertical radius `RY`. `circle` is sugar for `ellipse` with `RX = RY`.

A pixel at offset `(dx,dy)` from the centre is painted when `dx²·RY² + dy²·RX² <= RX²·RY²` (integer arithmetic, boundary inclusive). With `RX = RY = r` this is `dx² + dy² <= r²`, the `circle` rule. A radius of `0` on one axis gives a line, on both a single pixel.

```pix
sprite egg 16x16 {
  ellipse 8,8 5,7 #f4e4bc
}
```

## `outline X,Y X,Y V [T]`

Hollow rectangle: the border of the `rect` with the same corners (inclusive, corners may be given in any order). `T` is the border thickness in pixels, default 1. If `T` is big enough that nothing is left inside, the whole rect is filled. `T` must be at least 1.

```pix
sprite frame 16x16 {
  outline 0,0 15,15 #fff       // 1px border
  outline 3,3 12,12 #f00 2     // 2px border
}
```

## `ring CX,CY R V [T]`

Hollow circle: the `circle CX,CY R` disc without its inner part. `T` is the thickness, default 1. A pixel is painted when `dx² + dy² <= R²` and `dx² + dy² > (R-T)²`; if `T >= R` the result is the filled disc. `T` must be at least 1. Unlike carving with `.`, a ring only paints its own pixels and leaves whatever is underneath inside it.

```pix
sprite halo 16x16 {
  fill #102030
  ring 8,8 7 #ffd700 2
}
```

## `mirror h` / `mirror v`

Make the canvas symmetric. `mirror h` copies the **left half onto the right half**, mirrored: for every `x < floor(W/2)`, pixel `(x,y)` is copied to `(W-1-x,y)`. `mirror v` does the same top → bottom. On an odd size the centre column (row) is left as is. The right (bottom) half is overwritten, including with transparent pixels. The axis must be `h` or `v`.

Draw one half, then `mirror`:

```pix
sprite wing 16x8 {
  rect 1,2 6,4 #c0392b
  pixel 3,1 #f1c40f
  mirror h
}
```

## `flip h` / `flip v`

Reflect the **entire canvas** in place, at the point the op runs. `flip h` swaps left↔right (`x → W-1-x`); `flip v` swaps top↔bottom (`y → H-1-y`). The axis must be `h` or `v`.

`flip` *moves* everything, so it re-orients a finished sprite; it does not make it symmetric. To symmetrize, use [`mirror`](#mirror-h-mirror-v).

```pix
sprite arrow 8x8 {
  fill .
  line 1,4 6,4 #fff   // shaft
  line 3,1 6,4 #fff   // upper barb
  line 3,7 6,4 #fff   // lower barb — arrow pointing right
  flip h              // whole canvas swapped → now points left
}
```

## Transparency

The canvas starts **fully transparent** and the PNG is written as RGBA, so anything you don't paint stays see-through. Three ways to work with it:

- **Leave it unpainted.** In ops mode the base is already clear, so `fill .` is optional — it's just an explicit way to say "transparent background." Paint your shapes and the surrounding pixels stay transparent.
- **`.` is the transparent value.** As a cell it's a clear pixel; as an op value it *erases* a region back to transparent — handy for carving holes:

  ```pix
  sprite donut 16x16 {
    circle 8,8 7 #2a9d8f   // solid disc
    circle 8,8 4 .         // punch a transparent hole
  }
  ```

  For a plain hollow circle or rectangle, use `ring` / `outline` instead.

- **Alpha in hex** — `#rgba` or `#rrggbbaa`. `#00000000` is fully transparent; partial alpha tints what's beneath:

  ```pix
  rect 0,0 15,15 #00000080   // 50%-opacity black wash
  ```

## Order matters

```pix
sprite layered 8x8 {
  fill #f00      // red base
  fill #0f0      // green wins
  circle 4,4 2 #00f  // blue dot on top
}
```

## Why ops over cells

For a 64×40 ship sprite:

- Cell grid: 2560 cell tokens, every one in the right column
- Ops: ~70 statements — `fill sky`, `rect hull`, `line mast`, etc.

LLMs are reliable at composing the latter. The cell grid form blows up on token alignment errors and there is no recovery.
