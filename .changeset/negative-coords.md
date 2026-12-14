---
"@pixel-dsl/core": minor
"@pixel-dsl/cli": patch
---

Allow negative coordinates in `rect`, `line`, `pixel` and `circle` (clipped to the canvas). Negative radius and non-positive sprite dimensions now report `parse.negative_radius` and `parse.bad_dimension`.
