# splat-streaming

- **`pnpm compare` can't see this scene.** The splat data streams over the
  network while frames run, and compare steps its frames back to back with no
  real time between them. At 40 and 120 frames both pages are still behind
  the "Streaming scene…" cover, so the result is `match 0.00%` of two covers.
  At 600 frames it is a race: of five runs, three compared two covers, one
  compared two revealed scenes (`match 0.00%`), and one caught the port
  revealed and the original not (`DIFFER`). None of that is the port.
  What was checked instead: the same held frame loop with 15 ms of real time
  after every frame, stepped until the cover lifts and the network has been
  quiet for 3 s. Run twice: the settled pictures match at 0.00% both times.
  The frame the cover lifts on moves with the network (22 and 22 in one run,
  22 and 32 in the other).
- **The reveal handler is attached once the splat is in the scene.** The
  original attaches it after `whenReady('pc-app')`, by which time the scene
  is built. In React the app exists before `lod-meta.json` has loaded, so the
  effect waits for the asset.
- **Removing `lod-range-min`** is `lodRangeMin={undefined}`: `<GSplat>` then
  applies the engine default, 0.
- `<GSplat unified>` and the `elementInput` warning: see `basic-splat.md`.
