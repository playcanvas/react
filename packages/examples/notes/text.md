# text

Matches its original, with four workarounds. All are library gaps in
`packages/lib`. The position trap in `notes/2d-screen.md` applies here too:
the scene waits for the font, so the `<Element>` mounts with its `<Entity>`.

## No component for the scene's settings

`<pc-scene fog="linear" fog-start="0" fog-end="8" fog-color="black">` has
nowhere to go: `<Application>` takes no scene props and there is no `<Scene>`.
The port sets `app.scene.fog` in an effect, from `useApp()`. The same will come
up for every other `<pc-scene>` attribute (exposure, gravity, the gsplat and
clustered-lighting settings).

## `<Element color>` turns a text element's color into NaN

The prop is typed as a string, like every other color prop. But `<Element>`
builds its schema from a mock `group` element, where `color` reads as `null`,
so the schema doesn't know it is a color and assigns the string to the engine
as it is. `color="#ffe81f"` gave `#aN` and no visible text. The same goes for
every prop that is `null` on a group element (the text and image ones):
`alignment` only works because the engine setter happens to take an array.

Workaround in the port: pass a `Color` cast to `string`.

## `<Element width>` is lost when `autoWidth={false}`

Props are applied in the engine class's declaration order, which puts `width`
before `fontAsset` and `autoWidth`. Setting the font measures the still-empty
text with auto width on and replaces the width (2.65 became 0.06), and
`autoWidth={false}` then keeps it.

Workaround in the port: `ElementWidth`, a component placed right after
`<Element>` that sets `entity.element.width` again.

## Text isn't fogged

Not a difference between the two prop sets: `<pc-element>` itself sets
`component._text._material.useFog = true` after creating a text element, so 3D
text fades into the scene's fog. The engine's default text material has fog
off, and `<Element>` has no prop for it. Without it the crawl was drawn at
full brightness all the way up.

Workaround in the port: an effect that sets `useFog` on
`app.systems.element.getTextElementMaterial(false, true, false)`, the engine's
shared material for world-space text in an MSDF font. That is the material the
original reaches through `component._text._material`.

Don't reach it through the element as the original does. A text element holds
the bitmap-font material until its font is bound, which happens a moment after
`<Element>` mounts. Setting `useFog` on `entity.element._text._material` in a
layout effect after `<Element>` matched on the dev server, where StrictMode
runs the effect twice, and was unfogged in the production build, where it
runs once and finds the bitmap-font material.

Compare's limit on the whole frame called the unfogged version a `match` at
0.93%: the text covers less than 1% of the frame, so every glyph pixel could
differ and still pass. Compare now also judges the frame in 32px tiles, which
catches a small subject like this one. It still only runs against the dev
server, so look at the production build too (`pnpm build`, then
`pnpm preview`).
