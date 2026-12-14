---
"@pixel-dsl/core": patch
"@pixel-dsl/cli": patch
"@pixel-dsl/lsp": patch
---

Malformed hex literals (`#`, `#12`, `#ggg`, `#123456789`, ...) now lex as one token and report a single `invalid_hex` diagnostic at the `#` instead of a misleading `parse.unexpected`.
