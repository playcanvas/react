---
"@playcanvas/react": patch
---

Pointer events now reach the entity of a unified `<GSplat>`. For a hit on a unified splat the picker returns the splat's component, which has an `entity` where a mesh instance has a `node`, so the hit was read as a miss. The engine only identifies a unified splat when `app.scene.gsplat.enableIds` is on.
