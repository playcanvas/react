# @playcanvas/react examples

Examples for `@playcanvas/react`, with a browser to look through them. Each one
is a port of an example from
[playcanvas/web-components](https://github.com/playcanvas/web-components/tree/main/examples),
written with React components in place of the `<pc-*>` elements.

They run against the library's source in this repo (`packages/lib/src`), not a
published build. So they are also the quickest way to see what a change to the
library does: edit the library, and the open example reloads.

They are published at <https://playcanvas.github.io/react/>, rebuilt on every
push to `main`.

## Run them

From the repo root:

```sh
pnpm install
pnpm --filter @playcanvas/react-examples dev
```

Open the address Vite prints. The browser lists the examples by category; each
is also a page of its own at `/<slug>.html`.

## Check a library change

`pnpm compare` renders every port next to the Web Components example it came
from and compares the two pictures. A port that no longer matches is a change
in what the library draws.

From `packages/examples`:

```sh
pnpm dev --port 5300 &
pnpm compare                # every port
pnpm compare glb-loader     # one
```

It needs Chrome installed and a network connection, because the originals load
from the Web Components site. It writes
`.compare/<slug>.png` (original, port, differing pixels) and exits 1 if a port
differs. Both pages are stepped through the same frames with the same clock
and random numbers, so a moving scene compares like a still one.

A few ports can't be fully compared this way, such as one that plays a live
video. For the two whose picture can't match, compare knows which part of the
picture differs: a difference there is reported as `known`, and one anywhere
else still fails. [STATUS.md](STATUS.md) says which ports these are, and what
was checked by hand instead.

## What is where

| Path                      | What                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `src/examples/<slug>.tsx` | One port. The file name is its slug                                                                                   |
| `src/scripts/`            | The originals' scripts, copied unchanged                                                                              |
| `src/lib/`                | Stand-ins for elements the library has no component for yet (`Sky`, `Model`, `Node`, `Material`, `Wasm`, `XrScripts`) |
| `src/browser/`            | The examples browser                                                                                                  |
| `src/page/`               | The page a single example is served as, with the loading bar `<pc-app>` has built in                                  |
| `scripts/`                | `compare`, and the held frame loop it renders with                                                                    |
| `public/example-assets/`  | The asset files the ports load, and the Basis and Draco decoders                                                      |

## Add a port

[PORTING.md](PORTING.md) is the recipe, and [STATUS.md](STATUS.md) lists every
Web Components example with whether it is ported, and what blocks it if not.

## Credits

The scenes, scripts and styles are from
[playcanvas/web-components](https://github.com/playcanvas/web-components) (MIT).
The models, textures, splats and fonts in `public/example-assets/` are copied
from its examples too; [CREDITS.md](CREDITS.md) lists each one's author and
licence.
