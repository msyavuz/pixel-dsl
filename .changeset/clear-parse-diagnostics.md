---
"@pixel-dsl/core": minor
---

Lex and parse diagnostics now use plain language and always carry a `hint`. `parse.unexpected` is split into `parse.unexpected_token`, `parse.unexpected_eof` and `parse.unknown_op`; chevrotain token names, offsets and `-->` markup no longer appear in messages. The parser now recovers and can report errors in more than one declaration.
