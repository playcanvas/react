# 2d-screen

Matches its original, with one workaround and one trap. Both are library gaps
in `packages/lib`.

## `<Screen>` doesn't accept `scaleMode="none"`

`<pc-screen>` defaults to `scale-mode="none"` (the engine's `SCALEMODE_NONE`),
so the original's text is drawn at its own size. `<Screen>` validates
`scaleMode` against `'blend' | 'stretch' | 'fit'`, warns on `"none"` and falls
back to `"blend"`. With its default `referenceResolution` of 1280×720 that
scaled the text to 0.79 on the 960×600 compare page. The engine only has
`none` and `blend`; `stretch` and `fit` aren't engine scale modes.

Workaround in the port: `ScaleModeNone`, a component placed right after
`<Screen>` that sets `entity.screen.scaleMode = SCALEMODE_NONE` in a layout
effect on every render. It has to be a sibling and not an effect in the
parent: `<Screen>` re-applies every prop on every render, and under
StrictMode its effects run a second time on mount, after a parent that was
already mounted has run its own.

Fix in the library: accept `'none'` (and drop the two values the engine
doesn't have) in `components/Screen.tsx`.

`<Screen>`'s other defaults differ from `<pc-screen>` too (`screenSpace` true
against false, `referenceResolution` 1280×720 against 640×320). Neither
matters here: the original sets `screen-space`, and the reference resolution
is unused with scale mode `none`.

## An `<Element>` mounted after its `<Entity>` loses the entity's position

`<Element>` applies every prop of the engine component on every render,
given or not, with defaults read from a mock `group` element. Among them are
`left`, `bottom`, `right`, `top`, `margin`, `width`, `height`,
`calculatedWidth` and `calculatedHeight`, and each of those setters moves the
entity. The position survives only because `<Entity>` applies its `position`
in a layout effect that runs after its children's.

That order doesn't hold when the element mounts later than the entity. The
first version of this port rendered each entity straight away and its
`<Element>` once the font had loaded (`{font && <Element … />}`). Under
StrictMode the new element's effects run twice, the second time after the
entity's, so the three texts ended at (8, 8), (-112, 17) and (8, 8) instead of
(0, 40), (0, 0) and (0, -40).

What the port does instead: the scene renders nothing until both fonts are
loaded, so every `<Element>` mounts in the same commit as its `<Entity>`. That
is also what the original does (its `<pc-asset>`s load before the scene is
built). Nothing in the port re-renders afterwards. A re-render is a second
trap: the element's defaults are applied again, and `<Entity>` puts its
position back only when its `position` prop changed. An array literal is new
on every render, so `text` and `text3` recover. `text2` has no `position`
prop, and when I forced a re-render to check, it moved to (-112, 17).

Fix in the library: `<Element>` should apply only the props it was given, as
`<Camera>` and `<Render>` do (`validatePropsPartial`), and pass them to
`addComponent('element', data)` the way `<pc-element>` does.
