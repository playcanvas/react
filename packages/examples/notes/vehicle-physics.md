# vehicle-physics

`pnpm compare vehicle-physics`: match, 0.00%.

Checked on a held clock: both pages were stepped 475 frames at 1/60 s with the
same input, and the truck was read from both after every frame. The input:
settle, W, W and D, S, W and A, Space, coast, the Accelerate pad, the Steer
left pad, both released (one by sliding off), the Reset button, then R. The
truck's position and rotation, the camera's position, a front wheel's local
position, speed, rpm and gear have a worst difference of exactly 0 over the
475 frames. The lit state of the five pads and the readout (speed, rpm, the
number of gear boxes, the engaged box, the redline class) agree on every
frame.

Also read from both live pages: the terrain's diffuse map has anisotropy 8,
the scene has exposure 0.38 and exp2 fog at 0.0035, and `app.keyboard`
exists.

## Traps

- **Bodies enter the world in document order, and none before both models are
  in.** The truck, then the terrain, then the walls. The port keeps a counter
  that an effect raises one step per render once physics, the truck model and
  the terrain model are all there, and each group mounts its `<Collision>` and
  `<RigidBody>` at its step. The truck must not be simulated without its
  wheels or the ground.
- **A script handed an entity waits for it.** `target="entity:vehicle"` and
  `sun-light="entity:sun"` are refs held in state, and the `<Script>` mounts
  when the entity exists.
- **The readout is written in the frame, with `flushSync`.** As plain state it
  showed the frame before.
- **`<Collision>` and `<RigidBody>` must mount and unmount as one unit.** See
  the second gap below. The terrain's are one component (`TerrainBody`); a
  wall's are inside its own `<Entity>`; the truck's are in a fragment that
  has siblings, which React keeps as a unit.

## Library gaps

- **`<Script>` cannot hold a script that must be made once.** In development
  React's StrictMode runs every effect twice, so `<Script>` creates its
  script, destroys it and creates it again. `vehicleWheel` registers with the
  vehicle when it initializes and cannot be taken back out (its file says
  wheels live as long as the car), so the truck had eight wheel rays, four
  from dead scripts, and drove differently. The port's `Wheel` creates the
  script on the node through the engine unless it is already there.
- **Removing `<Collision>` while `<RigidBody>` stays crashes Ammo.** The
  engine frees the shape and leaves the body pointing at it; adding the
  collision back enables that body (`CollisionComponent.onEnable` →
  `enableSimulation` → `updateSingleAabb`, "is not a function" inside
  sync-ammo). StrictMode does exactly that when the two are separate
  top-level children: each new child is remounted by itself. Two siblings
  written straight into a `<Node>` (or any parent whose only child is the
  fragment holding them) are separate; wrapped in one component they are
  remounted together, collision off, body off, collision on, body on.
- **A compound collider must be written after its child shapes.** React
  unmounts siblings in the order written. With `<Collision type="compound">`
  first, as in the original, it is removed before the `hull-collider` entity,
  and the engine throws in `_removeCompoundChild` (`getNumChildShapes` of
  null) on every unmount, and on mount under StrictMode. The port writes the
  hull first. The numbers are the same either way.
- **`<Collision type="mesh">` has no shape unless it is given geometry.**
  `<pc-collision type="mesh">` takes its entity's render asset by itself. The
  port passes `renderAsset={entity.render.asset}`.
- **`<Application>` creates no keyboard**, so `app.keyboard` is undefined and
  a script that reads it throws every frame. The port makes one on the window,
  as `<pc-app>` does.
- **No component for the scene's own settings**: `exposure` and fog are set on
  `app.scene`.

## A deliberate difference: `renderSceneColorMap`

As in `car-configurator`. The truck's glass (`Warthog_Glass_Mat`) refracts,
the original's camera has no scene color map (checked on the live page), and
the engine's debug build logs an error for it that the original's release
build does not. The port's camera asks for the map so its console is clean.
Compare is 0.00% with or without it.
