# first-person-controller

`pnpm compare first-person-controller`: match, 0.00%. The player agrees with
the original to full float precision on all 40 compared frames (it drops from
y = 2 and settles on the map at y = 0.9).

## Physics: where sync-ammo and the original's Ammo part ways

Checked by driving both pages with the same input on the held clock: click
for pointer lock, mouse look, S, A, D, arrow up, Shift+S, Space, W. Every
position and camera angle agreed to four decimals, with one exception. In one
run the player walked into a wall at an angle and slid along it; from the
frame after it touched the wall the port drifted, ending 1.1 cm from the
original (x 6.0566 against 6.0678).

That is the Ammo build, not the port. With the port switched to the build the
original loads (`modules/ammo/ammo.wasm.js`, by setting `globalThis.Ammo`
before `<Application usePhysics>` mounts), the same run agreed to full float
precision on every frame. `sync-ammo` 0.1.2 is an older Ammo, and the engine
says so in the console when the map's mesh colliders are built:

    This Ammo.js build does not expose btScaledBvhTriangleMeshShape: mesh
    colliders sharing a mesh at different scales, and rescaling a mesh
    collider at runtime, are not supported. Update Ammo.js.

It is a warning, so compare still passes. Falling, standing, walking on the
map and jumping are identical in both builds; a capsule pressed against a mesh
wall is where they differ.

## Traps

- **The player needs the map before it is simulated.** The original starts
  after every asset has loaded. In React the controller mounted as soon as
  physics was ready and fell through the world while the map was still
  loading: live, the player was at y = -361 after nine seconds. Compare
  cannot see this, because it loads with the frames held. The port mounts
  the controller from the map's `onReady`. The order the bodies enter the
  world does not change the numbers in this scene (tried both).
- **The map needs physics before its script starts.** `static-body.mjs`
  gives every mesh of the map a collision and a rigid body in `initialize`,
  and the engine makes nothing of either while there is no physics library:
  no shape, no body, and none later when the library does arrive. The
  original has loaded Ammo before its scene exists. Here the library is a
  module that loads beside the map, so when the map won, the player dropped
  through it (y = -75 after seven seconds, with the library held back 2.5 s).
  It never shows on a dev server, where the library is local and always
  first. The script is held until `usePhysics().isPhysicsLoaded`.
- **`<pc-app>` with no `backend` is WebGPU with a WebGL 2 fallback**, and the
  compare browser gives the original WebGPU. `<Application>` defaults to
  WebGL 2 alone, so the port passes
  `deviceTypes={[DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]}`.
- **A script that inspects its entity must mount after the components it
  looks for.** `FirstPersonController` adds its own collision and rigid body
  when the entity has none. `<Collision>` and `<RigidBody>` only add theirs
  once physics has loaded, so the `<Script>` is held until
  `usePhysics().isPhysicsLoaded`, and until the camera entity it needs exists
  (`camera="entity:camera"` is a ref held in state).

## Library gaps

- **`sync-ammo` is behind the Ammo the engine expects** (no
  `btScaledBvhTriangleMeshShape`): the warning and the wall difference above.
- **`<Application usePhysics>` cannot use an Ammo loaded by a script tag.**
  It uses `globalThis.Ammo` when one is there, but on unmount (and at once
  under StrictMode) it runs `delete globalThis.Ammo`, which throws
  `Cannot delete property 'Ammo' of #<Window>` for a global the Ammo glue
  script declared with `var`. So a page cannot bring the engine's own Ammo
  build without patching the library. Found while testing; the port does not
  do this.
