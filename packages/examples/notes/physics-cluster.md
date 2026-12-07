# physics-cluster

`pnpm compare physics-cluster`: match, 0.00%. It took a change to compare
itself: the 40 spheres start at random positions, and one seeded
`Math.random` gave the two pages different ones.

## Why one seeded stream was not enough

The example draws three numbers per sphere from `Math.random`, and so does
everything under the example:

- in the original, the engine makes each entity's guid from 31 draws. 93 are
  drawn before the first sphere, and the page module appends each sphere as
  it positions it, so the stream runs 3 for a position, 31 for that sphere's
  guid, 3, 31, and so on;
- in the port, `react-dom` draws 2 as it loads, the library's mock entities
  (for its prop schemas) 310, and then the 120 for the positions come in one
  run, before any sphere's entity exists.

So sphere 1 started at draws 94 to 96 in the original and 313 to 315 in the
port (66% of pixels differed). No arrangement of the port lines the two up
short of imitating the engine's bookkeeping, and under StrictMode the port's
entities are made twice over anyway.

## Two streams

`scripts/frames.ts` gives the example's own code one seeded stream and
everything else a second. Whose call it is comes from the frame that called
`Math.random`: `/examples/` in the original's URL, `/src/examples/` or
`/src/scripts/` in the port's. That gives both pages the same 40 start
positions. With it:

- 40 frames (compare's own moment): match, 0.00%;
- 120, 200 and 300 frames, as the spheres fall in and settle into the
  cluster: match, 0.00%;
- the pointer moved through the cluster on the same frames in both (five
  positions over 140 frames, one sphere knocked clear of the cluster): match,
  0.00%.

No other port's verdict changed with it. It reads source URLs, so it only
tells the two apart on the dev server, where modules aren't bundled.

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
