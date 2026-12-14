---
"@pixel-dsl/core": minor
"@pixel-dsl/cli": minor
---

Behaviour change: ops with partial alpha (`#rrggbbaa`, `#rgba`) now composite onto the canvas with integer source-over blending instead of replacing the pixel, matching the documented "wash" behaviour. `.` still erases to fully transparent. Opaque ops are unaffected.
