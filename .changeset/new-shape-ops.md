---
"@pixel-dsl/core": minor
"@pixel-dsl/lsp": minor
"@pixel-dsl/cli": minor
"tree-sitter-pixel-dsl": minor
---

Add `mirror h|v` (copy one half onto the other, mirrored), `outline x0,y0 x1,y1 V [T]` (hollow rect), `ellipse cx,cy rx,ry V` (filled; `circle` is `rx=ry`) and `ring cx,cy r V [T]` (hollow circle). Highlighting, completion, hover, docs and the agent skill cover them.

`ring`, `mirror`, `outline` and `ellipse` are now reserved words: programs that use them as sprite, palette or color names must rename them.
