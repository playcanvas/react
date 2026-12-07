# video-texture

Not repeatable: the monitor shows a video that plays in real time, and
compare's held clock does not hold a `<video>`. Three runs of
`pnpm compare video-texture` gave 5.10%, 3.03% and 0.18% (the last one a
`match` by luck). Every differing pixel is inside the monitor's screen; the
rest of the picture is identical each time.

## What was checked instead

- **Both videos paused on the same frame.** Compare's method (held clock, 40
  frames, same tolerance), with one step added before the frames: pause the
  `<video>` in both pages and seek both to the same time. 0.00% of pixels
  differ, at 20 s and again at 45 s into the video.
- Orbit, zoom out and zoom in to the limit leave the camera in the same place
  as the original (to three decimals). Pan and fly are off in both.
- Live, the port has one `<video>`, muted, looping and advancing; after going
  back to the examples browser there is none.

## Traps

- **Compare could not take a picture at all.** A playing video keeps its
  request open, so the page never reaches `networkidle` and compare stopped
  with a timeout on both pages. `scripts/compare.ts` (shared) now goes on
  with what has loaded when that wait runs out. It costs the full 60 s wait
  on a page like this one.
- **The script's cleanup never ran.** `video-texture.mjs` stops its video
  and removes it from the page in a `destroy()` method, but the engine does
  not call a script's `destroy()`: it fires a `destroy` event. The original
  page never destroys the script, so it never shows. React destroys it when
  the example is left, and once at mount under StrictMode, so the port had
  two hidden videos playing and left both playing after going back to the
  examples browser. The script is copied unchanged; the port calls its `destroy()`
  from the event, through the `<Script>` ref.
- Seeking a paused video fires `canplaythrough` again and the script answers
  with `play()`. Only matters to a test that wants the video held still.

## Library gaps

- `<Application>` creates no `ElementInput`, so the XR menu's elements log
  `Elements will not get any input events because
this.system.app.elementInput is not created` (a warning, twice under
  StrictMode). `<pc-app>` creates one. The same warning is in every port
  that uses `<XrScripts />`.

## Wasm

Basis and Draco load through `src/lib/Wasm.tsx` unchanged.
