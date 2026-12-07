# gizmos

## Compare says DIFFER, by 1.57%, and why

Every differing pixel is inside the Markup panel (x 16–354, y 469–567 of the
960×600 frame); outside it the two pictures are identical.

The original's panel prints the selected entity "as it stands in the
document": `<pc-entity name="crate" position="0 0.7 0" …>`. The port has no
such document. Its scene is React state, so its panel prints the same entity
as the JSX it is rendered from: `<Entity name="crate" position={[0, 0.7, 0]} …>`.
That text is longer, wraps onto one more line, and makes the panel one line
taller.

To make it match instead, the panel would have to print Web Components markup
for a scene that is not made of Web Components.

## How the editor is put together

- The scene the gizmos edit is a reducer's state (`SCENE` is its start), one
  record of props per entity and per component, in the order they are
  written. It is rendered with `scene.map`, and the panel prints it. The
  original keeps this in the DOM's attributes.
- One effect owns everything imperative: the gizmos, their events, picking,
  the view cube. Tool, space, snap and selection are React state, pushed onto
  the gizmos by small effects.
- A gizmo moves the engine's entity. On each `transform:move` the port reads
  the entity back, rounds it as the original does, and writes it into the
  state, which renders it onto the entity again, rounded. The original does
  the same through `setAttribute`.

## Library gaps

- `enabled` is dropped by `<Camera>`, `<Light>` and `<Render>` with engine
  2.24: it is an accessor on `Component`, the base class, and the prop schema
  only reads the component class itself and its own prototype. So
  `<Camera enabled={false}>` renders. `Enabled` in the port sets it through
  `useParent()`.
- Nothing warns about a dropped or invalid prop in the browser.
  `utils/env.ts` reads `process.env.NODE_ENV`, there is no `process` in a
  Vite page, so `env` is `'production'` and every prop warning is off, in dev
  too.
- `<Entity>` has no `tags` prop. Set through a ref.
- `<Light color>` and `<Camera clearColor>` are typed `string`; an
  `[r, g, b]` array works and is what `color="1 0.72 0.4"` needs.
- Engine scripts (`playcanvas/scripts/esm/*.mjs`) have no types here, so the
  port declares the three members of `CameraControls` it uses.

## Why not the library's `<Gizmo>`

`@playcanvas/react` has a `<Gizmo>`: translate, rotate or scale, reporting
the new transform once a drag ends. The port makes the engine's gizmos
itself, as the original does, because the editor needs what `<Gizmo>` does
not reach: World and Local space, snapping, the transform while the drag is
still moving (the Markup panel follows it), and the bounding-box, light,
camera and icon gizmos beside the three tools.

## Traps

- **An `<Entity>` sets its position, rotation and scale again on every
  render**, the defaulted ones too. Anything that moves an entity without
  going through its props (camera controls, a gizmo, a script, physics) is
  undone the next time the component that renders that `<Entity>` renders.
  Here that reset the editor camera in the middle of a gizmo drag, and the
  dragged shape jumped by five units. The camera is a memoized component of
  its own, so it renders once.
- The page's `resize()` did two things; they are two listeners now, one in
  the camera for its field of view and one beside the gizmos for their size.
- With `deviceTypes={[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]}` the port runs
  on WebGPU, as the original does by default. No problem found.
- The engine's debug build warns "RotateGizmo#snapIncrement is deprecated".
  The original sets both increments on every gizmo, and so does the port.
