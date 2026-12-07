# Port status

One row per Web Components example. A port is **done** when its file exists in
`src/examples/` and `pnpm compare <slug>` says it matches. "Blocked" examples
use an element that `@playcanvas/react` has no component for yet; each is a
library gap to close first, not something to work around in the example.

| Example                   | Status                                                                                                                        |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `2d-screen`               | done                                                                                                                          |
| `3d-text`                 | done                                                                                                                          |
| `annotations`             | done                                                                                                                          |
| `ar-avatar`               | later: needs a camera or AR device                                                                                            |
| `ar-hand-gestures`        | later: needs a camera or AR device                                                                                            |
| `ar-optic-blast`          | later: needs a camera or AR device                                                                                            |
| `ar-sunglasses`           | later: needs a camera or AR device                                                                                            |
| `ar-wiener-storm`         | later: needs a camera or AR device                                                                                            |
| `area-lights`             | done                                                                                                                          |
| `basic-particles`         | blocked: no React component for `<pc-particle-system>`                                                                        |
| `basic-physics`           | done                                                                                                                          |
| `basic-shapes`            | done                                                                                                                          |
| `basic-sound`             | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`                                                               |
| `basic-splat`             | done                                                                                                                          |
| `car-configurator`        | done                                                                                                                          |
| `clipping-planes`         | done                                                                                                                          |
| `clock-tower`             | blocked: no React component for `<pc-audio-listener>`, `<pc-particle-system>`, `<pc-sound>`, `<pc-sound-slot>`                |
| `falling-blocks`          | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`                                                               |
| `first-person-controller` | done                                                                                                                          |
| `first-person-teleport`   | done                                                                                                                          |
| `gizmos`                  | done; differs from the original on purpose (its markup panel prints JSX, not HTML)                                            |
| `glb-animation`           | done                                                                                                                          |
| `glb-loader`              | done                                                                                                                          |
| `golden-meadow`           | blocked: no React component for `<pc-audio-listener>`, `<pc-sound>`, `<pc-sound-slot>`                                        |
| `head-tracked-window`     | later: needs a camera or AR device                                                                                            |
| `jelly-splat`             | done                                                                                                                          |
| `ocean-assault`           | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`, `<pc-sprite-clip>`                                           |
| `physics-cluster`         | done                                                                                                                          |
| `physics-joints`          | blocked: no React component for `<pc-joint>`                                                                                  |
| `positional-sound`        | blocked: no React component for `<pc-anim-clip>`, `<pc-audio-listener>`, `<pc-sound>`, `<pc-sound-slot>`                      |
| `product-viewer`          | done                                                                                                                          |
| `ragdoll`                 | blocked: no React component for `<pc-joint>`                                                                                  |
| `robot-arm`               | blocked: no React component for `<pc-anim-clip>`                                                                              |
| `scroll-story`            | blocked: no React component for `<pc-sound>`, `<pc-sound-slot>`                                                               |
| `scroll-view`             | blocked: no React component for `<pc-button>`, `<pc-layout-child>`, `<pc-layout-group>`, `<pc-scroll-view>`, `<pc-scrollbar>` |
| `shadow-cascades`         | done                                                                                                                          |
| `shoe-configurator`       | done                                                                                                                          |
| `solar-system`            | done                                                                                                                          |
| `spinning-cube-dom-api`   | done                                                                                                                          |
| `spinning-cube-umd`       | not applicable: `@playcanvas/react` ships ESM only, so there is no UMD build to show                                          |
| `spinning-cube`           | done                                                                                                                          |
| `splat-annotations`       | done                                                                                                                          |
| `splat-flipbook`          | done; advances as files download, so compare is only repeatable for the first frames                                          |
| `splat-streaming`         | done; streams its data, so compare only sees the loading cover (checked settled, by hand)                                     |
| `sprites`                 | blocked: no React component for `<pc-sprite-clip>`                                                                            |
| `text`                    | done                                                                                                                          |
| `third-person-controller` | blocked: no React component for `<pc-anim-clip>`                                                                              |
| `tweening`                | done                                                                                                                          |
| `ui-layout`               | blocked: no React component for `<pc-button>`, `<pc-layout-child>`, `<pc-layout-group>`                                       |
| `vehicle-physics`         | done                                                                                                                          |
| `video-recorder`          | done                                                                                                                          |
| `video-texture`           | done; plays a live video, so compare only matches with both videos paused                                                     |
