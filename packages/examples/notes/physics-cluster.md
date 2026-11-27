# physics-cluster

`pnpm compare physics-cluster`: **DIFFER, 66.37%**. The port is not what
differs: the 40 spheres start somewhere else in each page, because the two
draw their random start positions from different places in compare's seeded
stream. With the same start positions the two pages match at 0.00% (below).

## Why compare can't match it as it stands

Compare gives both pages one seeded `Math.random`. The example draws three
numbers per sphere from it, and so does everything under the example:

- in the original, the engine makes each entity's guid from 31 draws. 93 are
  drawn before the first sphere, and the page module appends each sphere as
  it positions it, so the stream runs 3 for a position, 31 for that sphere's
  guid, 3, 31, and so on;
- in the port, `react-dom` draws 2 as it loads, the library's mock entities
  (for its prop schemas) 310, and then the 120 for the positions come in one
  run, before any sphere's entity exists.

So sphere 1 starts at draws 94 to 96 in the original and 313 to 315 in the
port. No arrangement of the port lines the two up short of imitating the
engine's bookkeeping, and under StrictMode the port's entities are made twice
over anyway.

## What was compared instead

A scratch copy of `scripts/compare.ts` (not committed) with one change: the
example's own code draws from one seeded stream and everything else from a
second. Whose call it is comes from the frame that called `Math.random`:
`/examples/` in the original's URL, `/src/examples/` or `/src/scripts/` in the
port's. That gives both pages the same 40 start positions. With it:

- 40 frames (compare's own moment): match, 0.00%;
- 120, 200 and 300 frames, as the spheres fall in and settle into the
  cluster: match, 0.00%;
- the pointer moved through the cluster on the same frames in both (five
  positions over 140 frames, one sphere knocked clear of the cluster): match,
  0.00%.

The whole suite was run with that copy as well, to see whether the change
would move any other port: the verdicts are the ones the unchanged script
gives (`gizmos` differs by the same 1.57%, and `video-texture` is the video
that the held clock does not hold; both are in their own notes).

The change belongs in the shared script if it is wanted. I did not make it
there.

## Library gaps

- **Nothing for the scene's gravity.** `<pc-scene gravity="0 0 0">` has no
  prop to map to: `<Application>` leaves `scene` out, and nothing reaches the
  rigid body system. The port sets `app.systems.rigidbody.gravity` from a
  small `SceneGravity` component through `useApp()`.
- `<Application>` defaults to WebGL 2; `<pc-app>` to WebGPU with a WebGL 2
  fallback. The port sets `deviceTypes` to the original's.

## Traps

- **A script that uses its entity's rigid body must mount after physics has
  loaded.** `gravity.mjs` calls `this.entity.rigidbody.applyForce()` on every
  frame, and `<RigidBody>` adds nothing until `usePhysics().isPhysicsLoaded`.
  The spheres are held until then. They also come after the pointer in the
  JSX, which is the order the bodies enter the world in the original: the
  pointer is in the scene, and the spheres are appended to it once it is
  ready.
- **The start positions are drawn once per mount**, in a `useState`
  initializer. Under StrictMode React calls an initializer twice and keeps
  the first result, so in development 240 numbers are drawn for 120 used.
- `cameraFrame`'s `ssao` group is built from the script's own class, as in
  `notes/annotations.md`.
