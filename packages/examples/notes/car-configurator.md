# car-configurator

`pnpm compare car-configurator`: match, 0.00%.

Checked by hand in both pages: clicking a swatch (Guards Red) leaves the same
numbers on the `coat` material in the original and the port (diffuse, metalness,
clear coat, gloss), the same name and finish in the panel, one pressed swatch,
and one panel in the document.

## `<Node>`, the stand-in for `<pc-node>`

`src/lib/Node.tsx` (with `src/lib/nodePointer.ts` for its pointer events) is
new with this port and is what `product-viewer`, `clipping-planes` and
`vehicle-physics` use too. The library's own take is `Gltf`, `Modify.Node` and
`useEntity` in `packages/lib/src/gltf/`. They were not used, for these
reasons:

- **They only work under `<Gltf>`, and the ports use `<Model>`.** `<Gltf
asset>` instantiates the GLB straight under the current parent, with no
  entity of its own, so it has nowhere to put `<pc-model>`'s `position`,
  `rotation`, scripts or components. `<Model>` is an `<Entity>` with `<Render
type="asset">` and has no Gltf context, so `Modify.Node` and `useEntity`
  throw inside it (`useGltf must be used within a <Gltf> component`).
- **`Modify.Node` can add children and change or remove a light, render or
  camera component. It cannot set `enabled`, `position`, `rotation` or
  `scale`** on the node, which is all this example needs (`enabled="false"`),
  and what `product-viewer` animates.
- **No material override by mesh instance.** `Modify.Render` can set the
  render component's `material`, which is every mesh instance at once, with
  nothing to select by name or index and no way back to the GLB's own
  material.
- **Nodes are matched by a dotted path from the GLB's root, not by name.**
  `**.Plane` is the nearest to `name="Plane"`. A node whose name contains a
  dot cannot be written as a path (this car has `bumper_front.001_2`); it
  takes a function instead (`path={(entity) => entity.name === '…'}`). There
  is no `index` for a name several nodes share (the rule applies to all of
  them), and a path that matches nothing is silent where `<pc-node>` warns.
- **No handle on the node.** `Modify.Node` has no `ref`. `useEntity` returns
  the entity, but relative to the parent it is called under and only inside
  `<Gltf>`.
- **No pointer events on a node.** See `notes/product-viewer.md`.

What the stand-in needed from the rest of `src/lib`: `<Model>` now tells its
children where the instantiated GLB is (`ModelContext`). The GLB's root is not
the model's entity but two levels down: `<Render type="asset">` adds an unnamed
entity of its own between them, where `<pc-model>` has host and content only.

## Traps

- **`bakedAo` bakes when every `<pc-model>` in the document has its content.**
  It asks the DOM (`document.querySelectorAll('pc-model')`), and in React
  there are none, so it would bake an empty scene the moment it initialized:
  no contact shadow. The port mounts the ground from the car's `onReady`.
  The script is copied unchanged.
- **`entity.enabled` is false for every node of a model that is not in the
  scene yet**, because it also answers for the node's ancestors. A `<Node>`
  binds in the same commit the model is instantiated in, before the model's
  entity has been added to its parent, so reading the authored state from
  `entity.enabled` recorded "disabled" for a node the GLB has enabled. The
  stand-in reads the node's own flag (`_enabled`, which has no public
  accessor).
- **A ref to an `<Entity>` is not set when its children's layout effects
  run.** `<Model>` first looked for the GLB through its own entity ref and
  found nothing; a child reaches the entity through `useParent()` instead.

## A deliberate difference: `renderSceneColorMap`

The port's camera has `renderSceneColorMap`; the original's has no
`scene-color-map`. The GLB's `lights` material refracts
(`useDynamicRefraction`), which needs the scene color map, and the original
does not ask for one (checked on the live page: `renderSceneColorMap` is
false, `lights` has `refraction` 1). Its engine build is the release one and
says nothing. The port runs on the engine's debug build under `pnpm dev`,
which logs an error on every load:

    A uSceneColorMap texture is used by the shader but a scene color texture
    is not available.

Compare fails on any console error, so without the prop the port is 0.00%
different and `DIFFER`. With it the picture is still 0.00% different and the
console is clean. Removing the prop is the one-line way back if the error is
preferred to the difference.

## Library gaps

- `Gltf` / `Modify.Node` / `useEntity`: the list above.
- `<Application>` has no way to run the engine's release build in
  development, so an engine debug message the original never shows counts as
  a port error.
