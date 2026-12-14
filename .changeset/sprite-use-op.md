---
"@pixel-dsl/core": minor
"@pixel-dsl/cli": minor
"@pixel-dsl/lsp": minor
---

Add `use NAME at X,Y [flip h|v]` to stamp one sprite into another. Cycles report `render.use_cycle`, unknown names `render.unknown_sprite`. `use` and `at` are now reserved words. The LSP gains go-to-definition on the used name and sprite-name completion.
