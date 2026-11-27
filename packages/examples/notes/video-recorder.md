# video-recorder

Matches: the resting frame is repeatable, because the camera is driven by `tweener` on the held
clock. What isn't repeatable is the recording itself (real-time encoding), so that was checked
on a real clock instead: Record at 720p/30 and 1080p/60, wait, Stop, in both pages. Same button
states, same canvas size while recording (1280x720 and 1920x1080, shown at 960x540 in the same
place), one `recording.mp4` each of similar size, canvas back to full size afterwards. Frame
counts differ run to run (84 against 92 in one pair), as they do between two runs of the
original.

## Traps

- **`video-recorder-controls.mjs` never cleans up.** It appends its panel to `document.body` and
  subscribes to `encode:*` on the app in `initialize`, with nothing on destroy: a Web Components
  page is never torn down. In React the script is destroyed when the page unmounts, and once
  more in development (StrictMode mounts twice), which left a stale panel on the gallery and a
  second download per recording. The script is copied unchanged, so the port undoes both from
  the script's `destroy` event, through a `ref` on `<Script>`. The recipe says DOM outside
  `<pc-app>` becomes JSX in a portal, but this DOM is built by a script that must stay as it is.
- **The gallery's `body` font leaked into the panel.** `src/style.css` set `color` and
  `font: 14px/1.5 …` on `body`; the original's `body` has neither, and the panel sits on `body`,
  so its rows came out 2px taller (0.38% of pixels, under compare's limit but wrong). The type is
  now on `.bar` and `.gallery` only.
- `video-recorder.mjs` imports `mediabunny`, resolved by the original's import map. It is now a
  dependency of this package, at the original's version (1.66.4).

## Library gaps

- `<GSplat>` defaults `unified` to `false` against the engine's `true` (see
  `notes/splat-flipbook.md`). The port passes `unified`.
- `<Application>` defaults to WebGL 2; `<pc-app>` to WebGPU with a WebGL 2 fallback. The port
  sets `deviceTypes`.
