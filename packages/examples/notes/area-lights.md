# area-lights

`pnpm compare area-lights`: match, 0.00%. It also matches at 0.00% with
`--frames` 100, 250, 330 and 385 (5 s into the sweep with its fade, 12.5 s in
the descent, 16.5 s in the dark, and 2.25 s into the second loop).

The checkbox was checked on the held clock too: both pages clicked on the
same frame and compared some frames later. Unticked during the sweep,
unticked and ticked again, unticked in the dark second and compared half a
second later, and unticked in the dark and compared in the next loop: 0.00%
each time. The compare script has no way to click; this was a scratch copy of
it with one more line.

## Library gaps

- **`<Application>` has nothing for `area-light-luts`.** The original names a
  JSON asset on `<pc-app>`, which calls `app.setAreaLightLuts()` and sets
  `scene.lighting.areaLightsEnabled`. The port does both through `useApp()`
  in `useAreaLightLuts`.
- **`useAsset` refuses the `json` type** ("Unsupported asset type"). It lists
  texture, gsplat, container, model and font. The tables are loaded with
  `app.assets.loadFromUrl` instead.
- **`<Light>` assigns every property of the engine component each time it
  renders, given or not.** The defaults come from a mock light. Rendering it
  again to change `shape` and `intensity` also set `color` back to white,
  over the color `lightShow` had given the bar. It showed when the box was
  unticked in the dark second of the loop, when no script is writing the
  color: the floor lit white where the original's lit in the bars' last hue.
  It was inside compare's tolerance, and visible in the picture. The port
  renders each shaped light once and writes the two properties from a sibling
  (`AreaSwitch`), which is what the original's toggle does to the attributes.
- **No way to hand a script another entity.** `camera="entity:camera"`,
  `fade="entity:fade-image"` and each bar's `point-a` / `point-b` are looked up
  by name through `useApp()` once the scene holds them (`useEntities`), kept
  in the state of the small component that needs them. Other ports keep a ref
  in state; here that state would sit in the scene and render all of it again
  (see the trap below), and there are 26 joints.
- **`<Screen>` has no `scaleMode="none"`.** Same workaround as
  `notes/2d-screen.md`, copied here.
- `<Application>` defaults to WebGL 2; `<pc-app>` to WebGPU with a WebGL 2
  fallback. The port sets `deviceTypes` to the original's.

## Traps

- **Nothing in the scene may render a second time.** Five scripts own what
  the JSX also states: `lightBar` and `lightFadeIn` the lights' intensities,
  `lightBar` the bars' places and the strips' materials, `lightWave` the
  joints, `areaLightsShow` the camera and the fade's opacity. `<Entity>` puts
  its transform back on every render (an inline array is a new one),
  `<Light>` and `<Element>` every property, `<Render>` its material. So:
    - the scene waits for its textures and the lookup tables and is built in
      one commit, as the original builds its scene after its assets;
    - the checkbox's state lives in `LightsPanel`, which takes the scene as
      `children`, and reaches the lights through a context. Ticking it renders
      the panel and the 29 `AreaSwitch`es and nothing else;
    - the two components that look entities up (`Show`, `Bars`) hold only
      entities without a transform of their own at their top.
- **The bars mount one commit after the rest**, once their joints are found.
  That is the original's order too: its page module stamps the bars out after
  `whenReady('pc-scene')`, and `lightShow` gathers what it finds under its
  entity until its delay runs out.
- **Script order follows the JSX**, and it matters here: `areaLightsShow`
  restarts the light scripts and has to run before them in the frame, or each
  loop after the first starts them a frame late. Its `<Script>` mounts with
  the scene, with no camera yet, and is handed the camera a moment later. The
  script does nothing until it has one.
- `cameraFrame`'s groups are built from the script's own classes, as in
  `notes/annotations.md`.
