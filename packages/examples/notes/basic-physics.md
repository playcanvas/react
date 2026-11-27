# basic-physics

`pnpm compare basic-physics`: match, 0.00%. The two boxes also agree with the
original to full float precision on every one of the 40 compared frames
(positions and rotations read from both pages on the held clock).

## Physics

- `<pc-wasm name="Ammo">` is `<Application usePhysics>`. It imports the
  optional `sync-ammo` package, now a dependency of this package. `sync-ammo`
  is a different build of Ammo from the one the original loads
  (`modules/ammo/ammo.wasm.js`), and for this scene the two give identical
  numbers.
- The simulation steps with the frame clock without help: the engine's
  rigid body system steps from the frame's `dt`, and `sync-ammo` is in place
  before the first frame.

## Traps

- **The order bodies enter the world changes the result.** The original
  creates its components in document order once its assets have loaded: box1,
  box2, ground. In React the ground mounts at once and the boxes when their
  GLB arrives, so the ground was first. Bullet orders each colliding pair by
  which body it met first, and with the pair swapped the top box bounced off
  as the mirror image of the original (x and the tilt negated), 1.57% of
  pixels. The port holds the ground until both boxes are in. A port with
  dynamic bodies that collide should keep the original's document order the
  same way.

## Library gaps

- **`<Collision>` with no `type` builds no shape.** Its schema says the
  default is `box`, but it applies `type: undefined` and the engine logs
  `Invalid collision system type: undefined`. On an entity that has a render
  component it infers the render's type instead, and for anything but a
  primitive that is not a collision type either: the ground here has the grid
  script's render component and got `Invalid collision system type: asset`.
  The port sets `type="box"`, the `<pc-collision>` default, on all three.
