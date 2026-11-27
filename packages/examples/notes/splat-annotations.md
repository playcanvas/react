# splat-annotations

- **`<Script>` assigns object attributes whole.** `<pc-script-instance>`
  merges `attributes='{"vignette": {…}}'` into the script's existing
  `Vignette`; `<Script vignette={…}>` replaces it with the object given. The
  original sets all six vignette fields, so the port passes all six. A port
  that sets only some fields of a grouped attribute (`bloom`, `grading`, …)
  must start from the script's own class, e.g. `Object.assign(new Vignette(),
{…})`, or the missing fields are `undefined`.
- **Script order is creation order.** `AnnotationManager` has to exist before
  any `Annotation` announces itself. `<Script>` creates its script in an
  effect and the engine initializes it on the spot, so the manager's
  `<Script>` must come before the annotation entities in the JSX, as it does
  in the original.
- `<GSplat unified>` and the `elementInput` warning: see `basic-splat.md`.
