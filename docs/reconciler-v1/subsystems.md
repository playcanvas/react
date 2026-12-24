# Cross-Cutting Subsystems Specification (`assets/*`, `Model.ts`, `pointer.ts`, `physics.ts`, `dom/*`, `testing.ts`)

---

## 1. Assets, Decoders & `AssetCache` (`assets/*`)

### Suspense-First Hooks + Non-Suspending Escapes
Primary hooks suspend via React 19 `use(entry.promise)` and return `pc.Asset` directly (no `{ asset, loading, error }` boilerplate):
- `useAsset(src, type, options?)` — accepts **all** PlayCanvas asset types (no v0 allowlist blocking `json`, `binary`, `animation`, `textureatlas`, `sprite`).
- Typed wrappers: `useModel` (`container`), `useSplat` (`gsplat`, supports `string | SogsDescriptor`), `useTexture`, `useEnvAtlas`, `useAudio`, `useFont`, `useJson`, `useBinary`, `useAnimation`, `useTextureAtlas`, `useSprite`.
- `useAssets(requests)` — initiates all fetches in parallel before calling `use()` so scenes never waterfall sequentially.
- `preloadAsset(app, src, type, options?)` — imperative warm-up. The asset stays loaded for as long as the app lives.
- **Lazy registration (`{ lazy: true }`)**: registers `pc.Asset` with `preload: false` and returns it synchronously *without* suspending (`scroll-story` audio pattern).
- **Progress & status**: `useAssetStatus(src, type, options)` and `useLoadingProgress()` subscribe via `useSyncExternalStore` to the per-app `AssetCache` (replaces `Example.tsx` 20ms polling and `SplatViewer` `subscribe`).
- **HDR `encoding` option** on `useTexture`: `'rgbe' | 'rgbp'` expands into `{ type: TEXTURETYPE_RGBE | TEXTURETYPE_RGBP, mipmaps: false, minfilter: 'nearest', magfilter: 'nearest', srgb: false, addressv: 'clamp' }`.

### StrictMode-Safe Ref-Counted `AssetCache` (`WeakMap<AppBase, AssetCache>`)
- **One entry per type and URL**, like the engine's own cache. Options only count the first time; a second set of options warns in development.
- **Only an asset that was released gets a timer.** A component that suspends before it mounts leaves no trace, so nothing tells whether an asset is still waited for:
  - Unmounting the last user unloads the asset after 5 s. Leases are held in `useEffect`, not `useLayoutEffect`: React runs the cleanup of layout effects while a mounted component suspends again.
  - An asset that is loading is never unloaded.
  - One that loaded but that nothing mounted with is unloaded after a minute, at most once. If it is asked for again, it was being waited for.
- **A failure is kept until it was shown** (1 s after the first render that saw it), then the next render that needs the file loads it again. Forgetting it any earlier makes React load it over and over: a browser runs a `setTimeout(0)` before React renders the failure. `useAssetStatus` never retries by itself.
- A failure is always an `Error`, also when the engine passes a string or a handler throws.
- **Zero-side-effect lazy decoders (`decoders.ts`)**:
  - `configureDecoders({ draco, basis, meshopt })` and `<Application decoders={...} />`.
  - Never call `dracoInitialize` at module import. Initialize Draco / Basis (`lazyInit: true`) and Meshopt (`meshoptInitialize`) lazily right before the first `'container'` or `'texture'` load.

### `DeviceResourceTracker` (Engine 2.23+ GPU Teardown Safety)
- Primary rule: `<Application>` / `root.unmount()` synchronously flushes `reconciler.updateContainerSync(null, root)` *before* `app.destroy()`.
- Safety net: one `DeviceResourceTracker` per `AppBase` attaches a single `graphicsDevice.once('destroy', flushAll)` listener. Every tracked GPU object (`StandardMaterial`, `ShaderMaterial`, generated `EnvLighting` textures, `Picker`) wraps `.destroy()` in an idempotent `disposed` guard.
- For `useMaterial`: defer hook-unmount disposal via `queueMicrotask` and cancel if the same hook re-acquires during synchronous StrictMode remount (flush immediately if `DeviceResourceTracker` fires).

---

## 2. `<Model>`, `<Node>` & Public `createPortal` (`components/Model.ts`)

Deletes v0's entire `gltf/` (`Gltf`, `Modify.*`, `RuleProcessor`) subsystem.

- **`<Model asset={asset} variant={...} ... />`**:
  - Instantiates `asset.resource.instantiateRenderEntity()` synchronously during commit materialization (`owned: true`, destroyed on unmount without unloading shared `ContainerResource`).
  - Applies GLTF `KHR_materials_variants` (`applyMaterialVariant`) when `variant` changes.
  - Exposes `ref: Ref<pc.Entity>` and `onReady?: (entity, asset) => void`.
- **`<Node name="Wheel" index={0} | path="Armature/Wheel.001" | entity={pcEntity} ... />`**:
  - Implemented as an **adopted `EntityNode` (`owned: false`)** whose `resolveEntity` looks up the target inside the enclosing `<Model>` or parent `<Node>`:
    - `path` uses `/` separators (Blender names like `Wheel.001` never collide with dots).
    - `name` + optional `index` warns loudly in `__DEV__` with full `/`-paths if ambiguous and no `index` is provided.
  - **Baseline snapshot & restore**: lazily snapshots authored `_enabled`, `localPosition`, `localRotation` (`Quat`), `localScale`, `tags`, and `render.meshInstances[i].material` before overriding; restores exact GLB baselines when props return to `undefined` or `<Node>` unmounts (guarded against `target._destroyed`).
  - **Material overrides**: supports `materialOverrides={{ 'name:Paint': mat, 'index:0': mat, '*': mat }}` AND declarative `<StandardMaterial slot="name:Paint" ... />` children.
  - **Universal component adoption**: mounting `<Render castShadows={false} />` inside `<Node>` adopts the preexisting GLB `RenderComponent`, patches only specified props, and restores on unmount; mounting `<RigidBody>`, `<Collision>`, `<Script>`, `<Entity>` attaches directly onto the live GLB `pc.Entity` in the same commit.
  - **Refs & bubbling**: `ref` receives the live GLB `pc.Entity` on frame 1; pointer events bubble along the **React host chain** (`node.parent`), so sibling `<Node>`s behave as siblings even when nested in the GLB.

---

## 3. `PointerManager` (`runtime/pointer.ts`)

- **Costs nothing when unused**: no listeners and no `Picker` until an entity has a handler, and no picking on a move unless one is a hover handler.
- **One queue, one event at a time.** Picking reads the GPU back, which takes a frame or so. The queue keeps events in order, and while one is handled only the last move of each pointer waits. A result is used even if the pointer has moved on since; otherwise hover never fires while it moves.
- **Every pick updates hover first**, so a touch gets `enter` before `down`.
- **UI elements come first.** Ask the engine's hit test at the time of the pick (`_getTargetElementByCoords`). `_hoveredElement` is one mouse event late, and never set by touch. The element's own entity gets the event.
- **Cameras**: from the last one drawn to the first, those that draw to the canvas and cover the point, down to the first that clears it. Use `getSelectionAsync`, as `getSelection` returns nothing on WebGPU.
- **Splats** are picked as their component (`hit.entity`, not `hit.node`), and only with `app.scene.gsplat.enableIds`.
- **DOM semantics**: events bubble along the React tree (`node.parent`), so sibling `<Node>`s are siblings even if one contains the other in the GLB, and out of portals. A click needs the main button, at most 6 px of movement, and goes to what press and release have in common. A handler that throws does not stop the others.
- Tests pass `pick` to `new PointerManager(app, canvas, { pick })`.

---

## 4. WebGPU StrictMode Lifecycle & Transactional Physics

### `CanvasLifecycleQueue` (`runtime/canvas-lifecycle.ts`)
Eliminates the WebGPU `"context is not configured"` race under React 19 StrictMode:
- Per-canvas state in `WeakMap<HTMLCanvasElement, CanvasSlot>`: `{ chain: Promise<void>, active: { key, appPromise, app, refCount, disposeScheduled } | null }`.
- **StrictMode double-mount (same canvas, same config `key`)**: Mount #1 starts `initWebGpu()` (`refCount = 1`). StrictMode cleanup decrements `refCount` to `0` and schedules teardown in **`queueMicrotask`**. Synchronous Mount #2 runs before the microtask fires, increments `refCount` back to `1`, cancels teardown, and adopts the exact in-flight `appPromise` — **one device init, zero unconfigure**.
- **Real unmount**: microtask runs on `slot.chain`, awaits in-flight init, synchronously unmounts reconciler root first (`updateContainerSync(null, root)`), then calls `app.destroy()`.
- **Config change (`deviceTypes` / `graphicsDeviceOptions`)**: chains `destroy1` then `init2` strictly sequentially on `slot.chain` — overlapping WebGPU configure/unconfigure is impossible.
- **Defaults**: browser `deviceTypes = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]`, display DPR via `maxPixelRatio` (tracking `matchMedia` + WebGPU `devicerestored`).

### `PhysicsTransaction` & Modern Ammo (`runtime/physics.ts`)
- Physics host nodes (`collision`, `rigidbody`, `joint`) enqueue mutations into `container.physics` and execute once in `resetAfterCommit` in strict topological order:
  1. **Removals**: `joint` → `rigidbody` → `collision` (sorted deepest-first so child shapes detach before parent `compound`). If `<Collision>` detaches while `<RigidBody>` stays mounted on the same entity, disable/remove the body from `dynamicsWorld` first, remove collision, then let body stay safely inactive.
  2. **Additions / Updates**: `collision` (deepest-first; defaults `type="box"`; `type="mesh"` auto-inherits `entity.render?.asset`) → `rigidbody` (creates Ammo body once with final shape) → `joint` (both connected bodies present).
- **Singleton Ammo loader**: accepts `physics={true | { glueUrl, wasmUrl, fallbackUrl, ammo, gravity, fixedTimeStep, maxSubSteps }}`. Reuses existing `globalThis.Ammo` if already present, else loads configured URLs or dynamic `import('sync-ammo')`. Starts **in parallel** with `createGraphicsDevice()`. **Never calls `delete globalThis.Ammo`**.

---

## 5. `react-dom` Boundary, Single-Tree DOM Overlays & Testing

### Context, `<Activity>`, `<StrictMode>` & Suspense Bridging (`dom/bridge.tsx`, `dom/Application.tsx`)
- **Default**: Auto-bridge outer React Contexts, `<Activity>`, and `<StrictMode>` inside an isolated ~40-line adapter powered by `its-fine@^2.1.1` (`FiberProvider` + `useContextBridge` + `useActivityBridge` + `StrictMode` check), so third-party providers that keep their Context private (TanStack Query, React Router, Theme) work with zero config.
- **Suspense bridge**: `<Application fallback={<Loading />}>` wraps the PlayCanvas root in an internal `<Suspense>` that signals pending state back to `<Application>`'s outer `react-dom` tree so DOM fallbacks (`SplatViewer`'s poster, loading bars) work natively across the reconciler wall.

### DOM From Inside the Scene (`<DomPortal>`)
Screen-space HUDs should normally live *outside* `<Application>` sharing state via a store or lifted state. When it belongs with what is inside `<Application>`:
- `<Application>` creates one `OverlayStore` and renders `<OverlayHost store={overlayStore} />` in the **outer `react-dom` tree** beside `<canvas>`.
- `<DomPortal>` inside the 3D tree registers `{ id, children, target }` into `OverlayStore`; `<OverlayHost>` renders them via real `ReactDOM.createPortal` **inside the existing `react-dom` tree**.
- It therefore has the contexts around `<Application>`, but none from inside it: `useApp()` throws there.

### Three-Tier Vitest Strategy (`testing.ts`)
1. **Tier 1 — Pure Node (`*.node.test.{ts,tsx}`, `@playcanvas/react/testing`)**:
   - `createTestRoot({ strictMode?, frameloop?, width?, height? })` boots a real `Application` on `NullGraphicsDevice` (with layout-stub canvas) + `frameloop="manual"` + internal mock pointer picker + React `act()`.
   - Exposes `app`, `root`, `canvas`, `render(jsx)`, `rerender(jsx)`, `unmount()`, `stepFrame(dt)`, and `firePointer(type, targetEntity, extra)`.
   - Zero `jsdom`, zero `react-dom`, zero `vi.mock('playcanvas')`, runs in milliseconds.
2. **Tier 2 — `jsdom` (`*.test.{ts,tsx}`)**: Tests `<Application>`, `CanvasLifecycleQueue` StrictMode WebGPU races, `maxPixelRatio`, context bridging, `<Application fallback>`, and `<DomPortal>`.
3. **Tier 3 — Visual Parity (`packages/examples`)**: Playwright `pnpm compare <slug>` against real WebGPU/WebGL2 rendering, Ammo WASM, Draco/Basis/Meshopt decoders, and GPU picking.
