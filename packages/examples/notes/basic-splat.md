# basic-splat

- **`<GSplat>` turns unified rendering off.** Its schema defaults `unified` to
  `false` and applies that default, while engine 2.24 defaults the component
  to `true` and `<pc-gsplat>` leaves it alone. A bare `<GSplat asset>` renders
  through the deprecated path and logs `GSplatComponent#unified is
deprecated`. The port passes `unified` explicitly.
- **`<Application>` creates no `ElementInput`.** `XrMenu` (in `XrScripts`)
  warns `Elements will not get any input events because
this.system.app.elementInput is not created`, twice under StrictMode. The
  original has no such warning: `<pc-app>` creates one.
- **`src/lib/Sky.tsx` had no `center` or `scale`.** The original's dome sky
  sets both, so the stand-in now takes them, with the `<pc-sky>` defaults.
