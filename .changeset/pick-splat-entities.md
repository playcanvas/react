---
"@playcanvas/react": patch
---

Pointer events now reach an entity drawn by `<GSplat>`. From engine 2.24 the picker returns the splat component for a hit on a splat, which has an `entity` where a mesh instance has a `node`, so the hit was read as a miss.
