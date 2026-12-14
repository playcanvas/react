# Prop Diffing, Engine Mutation & Render-Loop Specification (`props/*`, `runtime/*`)

Verified against PlayCanvas 2.24.x (`build/playcanvas/src/`) and React 19.3 `react-reconciler@0.34.0`.

---

## 1. Zero-Allocation `commitUpdate` & `propValuesEqual`

React 19 removed `prepareUpdate`. `commitUpdate(node, type, prevProps, nextProps)` runs on every re-rendered host fiber whose props object changed identity.

**Invariant:** Diff `prevProps[k]` vs `nextProps[k]` — never compare against live `target[k]`. Comparing against live engine state clobbers values animated by scripts, physics, animations, or gizmos (the failure mode of `origin/apply-props`).

### `propValuesEqual(a, b)`
1. `a === b || (a !== a && b !== b)` (treats `+0 === -0` and `NaN === NaN`).
2. Flat arrays (`Array.isArray(a) && Array.isArray(b)`, `length <= 32`): scalar element-by-element loop (covers `Vec2/3/4`, `Quat`, `Color`, `Mat4(16)`, `layers`, `tags`). Inline `<Entity position={[0, 1, 0]} />` allocates zero objects and skips all engine writes on re-render.
3. Same-constructor PlayCanvas math objects (`a.constructor === b.constructor && typeof a.equals === 'function'`): invoke `a.equals(b)`. *(The constructor check prevents `Vec3.equals(Vec4)` from ignoring `.w`.)*
4. Same-constructor small `TypedArray`s (`length <= 32`): scalar loop.

### Two-Pass `commitUpdate` Algorithm
Use module-level scratch key buffers `_removedKeys: string[]` / `_changedKeys: string[]` (guarded by a re-entrancy depth counter falling back to local arrays if `depth > 0`):
1. Skip `children`, `ref`, `key`, and internal `__*` metadata props.
2. Route pointer handler keys (`onClick`, `onPointerEnter`, …) to `PointerManager` via O(1) `EventSlot.fn = nextFn` swaps — zero listener re-subscription churn.
3. Check `subtypeChanged` (e.g. `Element.type` changed `'text' ↔ 'image'`).
4. Collect keys removed (`prev !== undefined && next === undefined`), skipping old-subtype keys when `subtypeChanged`.
5. Collect keys changed/added (`!propValuesEqual(prev, next)`), plus still-present non-base keys when `subtypeChanged` (because PlayCanvas destroys `_text`/`_image` and builds a fresh default one).
6. **Fast path**: if both lists are empty, `return` immediately (0 allocations, `container.mutatedInCommit` stays `false`, demand renderer stays asleep).
7. Otherwise mark `container.mutatedInCommit = true` and execute inside `desc?.batchUpdate` if present:
   - Apply `subtypeKey` first and purge non-`baseKeys` from `node.defaults`.
   - Restore `_removedKeys` in priority order (in-place insertion sort) *before* applying `_changedKeys` (so removing `rotation` resets identity before `quaternion` writes).
   - Apply `_changedKeys` in priority order.

---

## 2. Aliasing-Safe Math Writes & Zero-Alloc Color Parser

### Zero-Allocation `parseColorInto(value, out: Color): boolean`
Replace PlayCanvas's allocating `Color.fromString` (`replace` + `intToBytes32`) with a `charCodeAt` parser supporting:
- `Color` instance (`out.copy(val)`)
- `[r, g, b]` and `[r, g, b, a]` (0..1 linear/HDR numbers)
- `0xRRGGBB` finite number
- `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` hex nibbles
- CSS named colors + `'transparent'` stored as packed 32-bit `0xRRGGBBAA` integers in a static map (case-normalized only on miss).

### Aliasing-Safe Math Writes

Auditing PlayCanvas component setters exposes **four distinct setter contracts** — never blindly pass one shared module-level scratch `Color`/`Vec3` to every setter:

| Strategy | Engine Behavior (Verified in Source) | Properties | Safe Zero-GC Write |
|---|---|---|---|
| **`directMethod`** | Raw scalar method sets `_dirtyLocal` (direct `.localPosition` mutation does NOT dirtify!) | `Entity`: `position` (`setLocalPosition`), `scale` (`setLocalScale`, accept scalar shorthand too), `rotation` (`setLocalEulerAngles`), `quaternion` (`setLocalRotation`) | Pass numbers directly (`0` allocations). |
| **`copyOnSet`** | Setter copies fields (`this._prop.copy(val)` or `.set(...)`) and often guards `if (!this._prop.equals(val))` | `Camera.clearColor/rect/scissorRect`, `RigidBody.*Factor/*Velocity`, `Screen.*Resolution`, `Element.anchor/pivot/margin/color/outlineColor/shadowColor/alignment/rect/shadowOffset`, `Sprite.color`, `LayoutGroup.alignment/padding/spacing`, `StandardMaterial.*` | Populate module-level scratch `_c`/`_v2`/`_v3`/`_v4`/`_q` and assign `target[key] = _scratch` (`0` allocations). |
| **`refInPlace`** | Setter stores the passed reference directly without `===` early-out | `Light.color`, `Light.cookieScale`, `Collision.halfExtents/linearOffset/angularOffset`, `ParticleSystem.emitterExtents/emitterExtentsInner/particleNormal/wrapBounds`, `ScrollView.mouseWheelSensitivity` | Lazily allocate **1 owned math object** in `node.mathPool.get(key)`; mutate in place and assign (`0` steady-state allocs, `0` aliasing). |
| **`refPingPong`** | Setter stores reference directly **AND** early-outs on `oldValue === newValue` | `Light.cookieOffset` (`scene/light.js:559`), `Button.hoverTint/pressedTint/inactiveTint/hitPadding` | Lazily allocate a **2-slot ring `[a, b]`** in `node.mathPool.get(key)` and alternate `flip ^= 1` before assigning (`0` steady-state allocs, defeats `===` guard). |
| **`unknownFallback`** | Unlisted prop on future PlayCanvas classes or custom `Script`s | Tier-2 live-instance inspection (`target[key] instanceof Vec3/Color/...`) | If own data prop (no prototype setter): mutate in place; if setter exists: allocate fresh math object on change (always aliasing-safe). |

---

## 3. Lazy Default Restoration & Declarative `DESCRIPTORS` Table

Eliminate `getStaticNullApplication()` completely. Restore removed props (`<Light color="red" />` → `<Light />`) via **lazy capture-before-first-overwrite**:

1. Right before writing `key` on `node` for the first time, snapshot `cloneSnapshotValue(readDefault(target, key))` into `node.defaults` (cloning math objects via `.clone()` and arrays via `.slice()`).
2. When `key` transitions from defined → `undefined`, write `node.defaults.get(key)` back and delete `key` from `node.defaults`.

### 5 Subtle Edge Cases Handled Explicitly
1. **`Element.type` transitions (`'group' ↔ 'text' ↔ 'image'`)**: Declare `subtypeKey: 'type'` + `baseKeys` set. Initial `addComponent('element', { type })` constructs `_text`/`_image` first so real subtype defaults are captured. Dynamic `type` change purges non-`baseKeys` from `node.defaults` and re-applies still-present subtype props.
2. **Atomic-creation components (`collision`, `particlesystem`)**: Passing all initial props into `entity.addComponent(type, init)` avoids building throwaway Ammo shapes / particle emitters. Seed `node.defaults` for written keys from one lazily cached pure-JS `new system.DataType()` (`WeakMap<ComponentSystem, object>` — zero GPU/WASM).
3. **`Entity.enabled` getter**: Returns `_enabled && _enabledInHierarchy` (`false` while detached). Use `getDefault: (e) => (e as any)._enabled ?? true`.
4. **Staged mount on already-enabled entity**: When passing `{ enabled: false }` during staged `addComponent`, pre-seed `defaults.set('enabled', true)` before writing so removing `enabled={false}` restores `true`.
5. **`Light.cookieScale = null` crash**: Setting `cookieScale = null` while `cookieAngle !== 0` throws in PlayCanvas (`newValue.x`). Reset adapter guards `cookieAngle !== 0` by resetting to `Vec2.ONE` or zeroing `cookieAngle` first.

### Surgical `DESCRIPTORS` Table (~5% of Engine Surface)

Everything else needs zero custom code; these entries fix verified PlayCanvas 2.24 quirks:

| Target | Mode / Keys | Priority & Quirks |
|---|---|---|
| **`entity`** | direct | `name` (0), `position`/`scale`/`rotation`/`quaternion` (5, `directMethod`), `tags` (10, diff `add`/`remove`), `enabled` (100). |
| **`element`** | `staged`, `creationKeys: ['type']`, `subtypeKey: 'type'` | `type` (0) → `anchor` (1, `vec4`) → `pivot` (2, `vec2`) → `autoWidth`/`autoHeight` (3) → `margin`/`left`/`right`/`top`/`bottom` (4) → `width`/`height` (5) → `fontSize` (6) → `lineHeight` (7) → `color`/`outlineColor`/`shadowColor` (`color`), `alignment`/`shadowOffset` (`vec2`), `rect` (`vec4`), `fontAsset`/`textureAsset`/`spriteAsset`/`materialAsset` (`assetId`) (10) → `enabled` (100). |
| **`collision`** | `atomic` + `batchUpdate` | `type` (0, defaults to `'box'`; when `type === 'mesh'` and `renderAsset` omitted, inherit `entity.render?.asset`) → `halfExtents`/`linearOffset` (`vec3`, `refInPlace`), `angularOffset` (`quat`, `refInPlace`), `asset`/`renderAsset` (`assetId`) (5) → `enabled` (100). `batchUpdate`: toggle `data.initialized = false` across multi-prop updates, then call `recreatePhysicalShapes` once. |
| **`gsplat`** | `staged` | `unified` (0; defaults to `true` in 2.24; if toggling post-mount, disable→set→re-enable) → `material`/`highQualitySH`/`castShadows`/`layers` (5) → `asset`/`resource` (10) → `enabled` (100). |
| **`sound`** | `staged` | `positional`/`volume`/`pitch`/`distanceModel`/`refDistance`/`maxDistance`/`rollOffFactor` (5) → `enabled` (100). Never rewrites `positional` unless changed (avoids restarting playing audio). |
| **`screen`** | `staged` | `screenSpace` (0) → `scaleMode` (`'none' | 'blend'`, 1 — engine forces `'none'` if `!screenSpace`) → `scaleBlend`/`referenceResolution`/`resolution` (2) → `enabled` (100). |
| **`render`** | `staged` | `material`/`materialAssets` (0 — avoids throwaway default-material MeshInstance) → `type`/`asset`/`meshInstances` (5) → `castShadows`/`receiveShadows`/`lightmapped`/`renderStyle`/`layers` (10) → `enabled` (100). |
| **`rigidbody`** | `staged` | `type` (0 — `mass` & velocities ignore writes unless `type === 'dynamic'`) → `mass`/`*Damping`/`*Factor`/`*Velocity` (5) → `enabled` (100). |
| **`light`** | `staged`, `creationKeys: ['type']` | `type` (0) → `color` (`refInPlace`), `cookieScale` (`refInPlace`, null-safe reset), `cookieOffset` (`refPingPong`), `cookieAsset` (`assetId`) (5) → `cookieAngle` (6) → `enabled` (100). |
| **`camera`** | `staged` | `clearColor` (`color`, `copyOnSet`), `rect`/`scissorRect` (`vec4`, `copyOnSet`), `enabled` (100). |
| **`joint`** | `staged` | Apply motion/limit/spring props (5) **before** `entityA`/`entityB` (10) so the Ammo constraint builds once with full settings. |
| **`sprite`** | `staged` | `type` (0) → `color` (`copyOnSet`), `spriteAsset` (`assetId`), `layers` (5) → `enabled` (100). On clip removal call `clip.stop(); clip._destroy(); component.removeClip(name)` to avoid PlayCanvas's `removeClip` AssetReference leak. |
| **`particlesystem`** | `atomic` | `emitterExtents`/`emitterExtentsInner`/`particleNormal`/`wrapBounds` (`vec3`, `refInPlace`), `meshAsset` (`assetId`). |
| **`button`**, **`layoutgroup`**, **`scrollview`** | `staged` | Math coercions per table above; `scrollview` sets `viewportEntity`/`contentEntity`/`*ScrollbarEntity` last (10). |

### Dev Validation (`env.ts`)
- Publish dual `development` / `production` conditional `exports` (compile-time `__DEV__ = false` strips 100% of warnings & validation from prod bundles) with `import.meta.env?.DEV ?? process.env?.NODE_ENV !== 'production'` fallback for unbundled dev/test.
- In `__DEV__` only: build a lazy `WeakMap<object, Map<string, 'writable' | 'readonly' | 'method'>>` walking the live prototype chain (stopping before `EventHandler.prototype`/`Object.prototype`). Skip read-only getters (e.g. `Element.aabb`) with a synchronous `warnOnce`, and suggest distance-≤2 typos on unknown props. Synchronous `console.warn` preserves React 19 Owner Stacks.

---

## 4. Render Loop (`FrameScheduler`), `useUpdate`, & External `AppStore`

### `FrameScheduler` (`frameloop="always" | "demand" | "manual"`)
PlayCanvas's `app.autoRender = false` only skips `render()` while `AppBase.tick` keeps spinning `requestAnimationFrame` + `app.update(dt)` at 60–120 Hz.

Wrap `app.tick` **before** calling `app.start()`:
- **`"always"`** (default): continuous rAF (`app.autoRender = true`), pauses cleanly when `pauseWhenHidden` marks `!isVisible`, resets `app._time = performance.now()` on wake so post-idle `dt` doesn't spike.
- **`"demand"`**: `app.autoRender = false`, **0% CPU & 0% GPU when idle**. `invalidate(frames = 1)` bumps `pendingFrames`, sets `app.renderNextFrame = true`, and schedules 1 rAF if idle. Inside `tick`, decrement `pendingFrames` *before* `nativeTick`, cancel the unconditional rAF `nativeTick` queued, and re-schedule only if `pendingFrames > 0 || app.renderNextFrame` (so scripts/damping calling `invalidate()` stay smoothly alive until settled).
  - Automatic invalidation triggers: reconciler `resetAfterCommit` (only when `mutatedInCommit === true`), `graphicsDevice` `resizecanvas` / `devicerestored`, `app.assets.on('load')`, and passive canvas input (`pointerdown`, active-button `pointermove`, `wheel`, `touchstart`/`touchmove`, focused `keydown`) calling `invalidate(2)` so `CameraControls` damping wakes and runs to rest.
- **`"manual"`**: never schedules rAF; driven deterministically via `advance(dt, shouldRender = true)` (for tests & video capture).
- Always yield loop control when `app.xr?.session` is active.

### `FrameLoopManager` (`useUpdate` & `useAppEvent`)
- One `FrameLoopManager` per app registers once per phase (`preUpdate` ← `frameupdate`, `update` ← `app.on('update')` [default, sees post-physics & post-script transforms], `preRender` ← `prerender`, `postRender` ← `postrender`).
- `useUpdate(callback, priority = 0, phase = 'update')` stores `callback` in a `useLayoutEffect`-updated ref and inserts one `UpdateEntry { cbRef, priority, order, active }` into a `PhaseBucket`.
  - **0 re-subscriptions** on inline arrow closures, **0 per-frame allocations**, safe re-entrant removal (`active = false` + in-place compaction), deterministic priority + mount-order sorting.
- `useAppEvent(event, callback)` uses the same `useLayoutEffect` ref stabilization with a fixed-arity zero-rest trampoline.

### External `AppStore` (`runtime/store.ts`)
- Store mutable root state (`app`, `frameloop`, `invalidate`, `advance`, `size`, `dpr`, `physicsReady`, `loadingProgress`) in a lightweight external store (`getState`, `setState`, `subscribe`).
- React Context (`Symbol.for('@playcanvas/react.store')`) holds **only the immutable store reference** — zero context re-renders.
- Expose `useStore(selector, eq?)` via `useSyncExternalStore`, plus convenience hooks `useApp()`, `useInvalidate()`, `useAdvance()`, `usePhysics()`, `useLoadingProgress()`.

---

## 5. Modular `AppBase` & Tree-Shakeable Presets

Always instantiate `AppBase` + `AppOptions` underneath (never monolithic `Application`, which statically imports all 23 systems + 25 handlers + XR/Lightmapper/Batcher/SoundManager, adding ~1.1 MB unminified / ~150 KB gzip to focused embeds like `SplatViewer`). Also never statically import `WebgpuGraphicsDevice` or `NullGraphicsDevice` inside the default WebGL2 path.

### Composable Presets (`@playcanvas/react/core`)
- **`splatPreset`**: `Camera`, `GSplat`, `Script` + `GSplatHandler`, `TextureHandler`, `ContainerHandler` (~35–45% smaller than full `Application`).
- **`standard3dPreset`**: `Camera`, `Light`, `Render`, `Anim`, `Script` + `ContainerHandler`, `TextureHandler`, `MaterialHandler`, `AnimClipHandler`, `AnimStateGraphHandler`.
- **`uiPreset`**: `Screen`, `Element`, `Button`, `LayoutGroup`, `LayoutChild`, `ScrollView`, `Scrollbar`, `Sprite` + `FontHandler`, `TextureAtlasHandler`, `SpriteHandler` (+ `ElementInput`).
- **`physicsPreset`**: `RigidBody`, `Collision`, `Joint`.
- **`audioPreset`**: `Sound`, `AudioListener` + `SoundManager` + `AudioHandler`.
- **`fullPreset`** (used by `@playcanvas/react`'s `<Application>`): all standard systems & handlers in PlayCanvas's canonical update order (keeping WebGPU, XR, and Ammo physics opt-in/lazy).

### Hidden PlayCanvas `AppBase` Invariants to Preserve in Presets
1. **Canonical system order matters**: `AppBase.init()` executes system `update` listeners in the exact array order of `appOptions.componentSystems` (`rigidbody`, `joint`, `animation`, `anim`, `model`, `render`, `camera`, `light`, `script`, `sound`, `audiolistener`, `particlesystem`, `screen`, `element`, `button`, `scrollview`, `scrollbar`, `sprite`, `layoutgroup`, `layoutchild`, `gsplat`). Always normalize/sort composed preset systems into canonical order so `sound`/`audiolistener` always run after `script`.
2. **`SoundComponentSystem` & `AudioListenerComponentSystem`** capture `app.soundManager` in their constructors — `audioPreset` must supply `soundManager: new SoundManager()`.
3. **`CollisionComponentSystem` & `JointComponentSystem`** require `RigidBodyComponentSystem` (`app.systems.rigidbody?.physicsWorld`).
4. **`ElementComponentSystem`** allocates a 1×1 GPU texture in its constructor and needs `appOptions.elementInput` for interactive buttons/UI.
5. **Dev safeguard**: If a component mounts in `<AppBase>` whose `app.systems[type]` is missing, throw in `__DEV__` naming the exact preset or `ComponentSystem` to add.
