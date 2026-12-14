# @playcanvas/react

## 0.12.0

### Minor Changes

- a25d853: Add a `maxPixelRatio` prop to `Application` and `ApplicationWithoutCanvas`, so apps can render sharply on high-DPI screens, for example `<Application maxPixelRatio={2} />`. The canvas renders at the smaller of this value and the display's pixel ratio, which is followed as it changes. When the prop is omitted, the engine's default is kept.
- 1738bf9: Added sound. `<Sound>` gives an entity a sound component and holds its `<SoundSlot>` children, one per named sound; `<AudioListener>` makes an entity the point positional sounds are heard from; and `useAudio` loads an audio file (`useAsset` now accepts the `audio` type).

    ```tsx
    const { asset } = useAudio('music.mp3');

    <Entity>
        <Sound positional={false}>
            <SoundSlot name="music" asset={asset} autoPlay loop />
        </Sound>
    </Entity>;
    ```

    A slot with `autoPlay` starts once it mounts and has an asset. Any other slot is played through the engine, as `entity.sound.play('name')`. `<Sound>` and `<SoundSlot>` write a prop to the engine only when it changes, so a value a script has set since, such as a volume it is fading, is kept.

### Patch Changes

- afff435: Fix a crash on engine 2.23 and later when an `<Application>` unmounts while a component inside it holds a material from `useMaterial`. The app's graphics device is destroyed before the components inside it clean up, and destroying the material after that threw. The material is now destroyed with the device.
- 5e95fa9: Pointer events now reach the entity of a unified `<GSplat>`. For a hit on a unified splat the picker returns the splat's component, which has an `entity` where a mesh instance has a `node`, so the hit was read as a miss. The engine only identifies a unified splat when `app.scene.gsplat.enableIds` is on.

## 0.11.7

### Patch Changes

- ef7eeab: Fix Script cleanup for scripts whose class name differs from their registered name (such as an explicit static `scriptName` after bundling or minification), so unmounting removes the script and remounting no longer warns about a duplicate.

## 0.11.6

### Patch Changes

- 2eaf1a9: Fix useAppEvent dropping arguments for custom events
- bb97cd6: Fix import crash in DOM-less environments (SSR/SSG) with engine 2.20.0–2.20.4: the module-scope null application's mock canvas now stubs `getBoundingClientRect`, which the `GraphicsDevice` constructor probes in those engine versions.

## 0.11.5

### Patch Changes

- 4f25e4e: Fix stale homepage URLs in package metadata: `@playcanvas/react` now points at the canonical docs path and `@playcanvas/blocks` at its GitHub README instead of the retired Vercel site.
- f88e26e: Fix the `Screen` and `Element` components, which previously failed to render.

    - `<Element>` threw `Cannot set property aabb` on mount: the generated prop schema included read-only engine getters (such as `aabb`) and tried to assign to them. It also applied `null` defaults for props the user never set, which broke settable-but-initially-null props like `color` (`this._color.copy(null)`). Read-only accessors are now excluded from the schema, and the schema no longer assigns `null`/`undefined` defaults.
    - `<Screen>` rendered nothing because `referenceResolution` was applied as a raw array; the engine setter reads `value.x`/`value.y`, so it now receives a `Vec2`.

    Also corrects the `Element` component's JSDoc (previously a copy of `Screen`'s, with an invalid example).

## 0.11.4

### Patch Changes

- 8a44703: Fix console errors when using GSplat with playcanvas 2.18+: exclude the read-only `id` and the removed `lodDistances`/`splatBudget` properties from the GSplat schema, and silence `console.error` during mock-component introspection so engine removal notices don't leak at import time.

## 0.11.3

### Patch Changes

- c1106f7: Fixed GSplat component props re-application causing splat to disappear during React re-renders. Added equality guards for `instance` and `material` properties to prevent destructive setter calls when the value hasn't changed.

## 0.11.2

### Patch Changes

- e564a0e: Fix GSplat `unified` property not being applied correctly. This fix allows users to load Gaussian Splats with LODs.

## 0.11.1

### Patch Changes

- 4f0986c: Relaxed "playcanvas" peer dependency from exact version 2.11.8 to ^2.11.8.

## 0.11.0

### Minor Changes

- e800b2e: Introduced a new declarative GLTF modification API. Users can now use the `<Gltf>` and `Modify` components to add, remove, and modify components (like `light`, `render`, `camera`) on entities within a loaded GLB hierarchy.

### Patch Changes

- 131b07d: Fixing issue with Application schema validation
- 86f01de: Adds a deprecation warning to OrbitControls
- 19a8f7f: Updated docs links and README refs

## 0.10.3

### Patch Changes

- 61b1f1d: Include nullish props in component schema

## 0.10.2

### Patch Changes

- deab2a7: Fix ensures font works with use asset hook
- f147fa5: Fixes a race condition with the Entity component when setting transform props

## 0.10.1

### Patch Changes

- 39c8647: Ensure any member defined with a setter is called appropriately
- 98dc81c: Prevents deprecation warnings flooding the console during prop validation

## 0.10.0

### Minor Changes

- fa859ed: Full removes the Grid Script. Please use the official version in the playcanvas engine
- 617939a: Fully removes the deprecated <EnvAtlas/> component
- 3edf166: Removes deprecated ShadowCatcher. Use the Playcanvas exported version
- fa859ed: Removes deprecated Grid Script. Use Playcanvas script instead
- 3082203: Adds a new `<Environment showSkybox={false}/>` prop which can hide the skybox layer.

## 0.9.1

### Patch Changes

- 6372f9c: Ensure better prop validation for components that only have a setter.

## 0.9.0

### Minor Changes

- 118c922: feat(playcanvas): update dependency playcanvas to v2.11.4

## 0.8.0

### Minor Changes

- 6c3f3c9: Exposes a new usePhysics hook to determine physics engine state

### Patch Changes

- 8138b6a: Fix type definition for Collision component to support proper Vec3 serialization
- f74918d: Fixes issue with Environment cleanup
- f5f3001: Allow custom events in useAppEvent
- 91fac3a: Fixes prop assignment for components with setters

## 0.7.0

### Minor Changes

- 1e8d7e6: Ensure onInteractionEvent callback does not run if there are no bound pointerEvents in the react tree
- 62d7178: Added a new Gizmo Component

### Patch Changes

- 28998cb: Update deps
- 0b08685: Ensure Picker is not running unnecessarily

## 0.6.0

### Minor Changes

- 637d196: Introduces a new <Environment/> component for environment lighting and deprecates the EnvAtlas component
- 842abe2: Deprecate useFrame and introduce useAppEvent API

### Patch Changes

- 28a7345: Deprecated Grid and ShadowCatcher scripts. These will be removed in the next major release
- 931eac0: Include TS Source inside source maps
- 9dae0be: Ensures the NODE_ENV is compatible in browser only environments. Defaulting to production
- 85229d7: Fixes an issue setting light colors

## 0.5.0

### Minor Changes

- 894ca08: Added new deviceTypes api for WebGPU and fallback devices

### Patch Changes

- 4917998: We now ensure build outputs retain .js suffix in import paths. This ensures compatibility with the ESM spec
