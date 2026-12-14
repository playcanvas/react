# Cross-Cutting Subsystems Specification (`assets/*`, `Model.ts`, `pointer.ts`, `physics.ts`, `dom/*`, `testing.ts`)

---

## 1. Assets, Decoders & `AssetCache` (`assets/*`)

### Suspense-First Hooks + Non-Suspending Escapes
Primary hooks suspend via React 19 `use(entry.promise)` and return `pc.Asset` directly (no `{ asset, loading, error }` boilerplate):
- `useAsset(src, type, options?)` — accepts **all** PlayCanvas asset types (no v0 allowlist blocking `json`, `binary`, `animation`, `textureatlas`, `sprite`).
- Typed wrappers: `useModel` (`container`), `useSplat` (`gsplat`, supports `string | SogsDescriptor`), `useTexture`, `useEnvAtlas`, `useAudio`, `useFont`, `useJson`, `useBinary`, `useAnimation`, `useTextureAtlas`, `useSprite`.
- `useAssets(requests)` — initiates all fetches in parallel before calling `use()` so scenes never waterfall sequentially.
- `preloadAsset(app, src, type, options?)` — imperative warm-up (`gcTime: Infinity`).
- **Lazy registration (`{ lazy: true }`)**: registers `pc.Asset` with `preload: false` and returns it synchronously *without* suspending (`scroll-story` audio pattern).
- **Progress & status**: `useAssetStatus(src, type, options)` and `useLoadingProgress()` subscribe via `useSyncExternalStore` to the per-app `AssetCache` (replaces `Example.tsx` 20ms polling and `SplatViewer` `subscribe`).
- **HDR `encoding` option** on `useTexture`: `'rgbe' | 'rgbp'` expands before cache-keying into `{ type: TEXTURETYPE_RGBE | TEXTURETYPE_RGBP, mipmaps: false, minfilter: 'nearest', magfilter: 'nearest', srgb: false, addressv: 'clamp' }`.

### StrictMode-Safe Ref-Counted `AssetCache` (`WeakMap<AppBase, AssetCache>`)
- **Recursive canonical cache key**: deep-sort keys recursively (fixes v0's `JSON.stringify(props, Object.keys(props).sort())` bug that stripped all nested keys under `data`), and assign `WeakMap` IDs to non-serializable callbacks (e.g. `Sogs` `mapUrl`).
- **Ref-counted leases + grace `gcTime` (default `5000ms`)**:
  - Hook acquires lease in `useEffect` (`refCount++`, cancels `gcTimer`) and releases in cleanup (`refCount--`, arms `gcTimer` at `0`).
  - Under React 19 StrictMode, synchronous remount cancels `gcTimer` — zero unload/refetch churn. Real unmounts reclaim VRAM cleanly after `gcTime`.
- **Zero-side-effect lazy decoders (`decoders.ts`)**:
  - `configureDecoders({ draco, basis, meshopt })` and `<Application decoders={...} />`.
  - Never call `dracoInitialize` at module import. Initialize Draco / Basis (`lazyInit: true`) and Meshopt (`meshoptInitialize`) lazily right before the first `'container'` or `'texture'` load.

### `DeviceResourceTracker` (Engine 2.23+ GPU Teardown Safety)
- Primary rule: `<Application>` / `root.unmount()` synchronously flushes `reconciler.updateContainerSync(null, root)` *before* `app.destroy()`.
- Safety net: one `DeviceResourceTracker` per `AppBase` attaches a single `graphicsDevice.once('destroy', flushAll)` listener. Every tracked GPU object (`StandardMaterial`, `ShaderMaterial`, generated `EnvLighting` textures, `Picker`) wraps `.destroy()` in an idempotent `disposed` guard.
- For `useMaterial`: defer hook-unmount disposal via `queueMicrotask` and cancel if the same hook re-acquires during synchronous StrictMode remount (flush immediately if `DeviceResourceTracker` fires).

---

## 2. `<Model>`, `<Node>`, `<Nodes>` & Public `createPortal` (`components/Model.ts`)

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
  - **Universal component adoption**: mounting `<Render castShadows={false} />` inside `<Node>` adopts the preexisting GLB `RenderComponent`, patches only specified props, and restores on unmount; mounting `<RigidBody>`, `<Collision>`, `<Script>`, `<Entity>`, `<Html>` attaches directly onto the live GLB `pc.Entity` in the same commit.
  - **Refs & bubbling**: `ref` receives the live GLB `pc.Entity` on frame 1; pointer events bubble along the **React host chain** (`node.parent`), so sibling `<Node>`s behave as siblings even when nested in the GLB.
- **`<Nodes match={glob | predicate}>`**: resolves all matching entities in the `<Model>` and mounts children via `createPortal(children, entity)` per match (covers `**[light]` bulk patching cleanly).

---

## 3. Demand-Driven `PointerManager` (`runtime/pointer.ts`)

Fixes all 10 v0 `picker.tsx` / `synthetic-event.ts` defects:

1. **Zero-Context host registration**: `<Entity>`, `<Model>`, and `<Node>` register `hostByEntity: WeakMap<GraphNode, EntityNode>` (zero `entity.getGuid()` calls). `commitUpdate` swaps handler refs in place on `node.pointerHandlers`.
2. **True zero GPU cost when idle**:
   - Track O(1) demand counters: `hoverCount`, `pressCount`, `wheelCount`.
   - When total === `0`: no `pc.Picker` allocated, no DOM listeners attached.
   - When `hoverCount === 0`: `pointermove` does zero picking (picking runs only on `pointerdown`/`pointerup`).
   - When `hoverCount > 0`: pick immediately on `pointermove` (eliminating 1-frame lag), abort-superseding stale in-flight hover picks and serializing event dispatch via a FIFO promise queue (`generation`-guarded on teardown).
   - Optional `<Application pickOnFrame />` (default `false`) enables stationary-cursor picking for moving meshes.
3. **Proper `PlayCanvasPointerEvent`**: real class delegating DOM getters (`clientX`, `clientY`, `button`, `buttons`, `pointerId`, `pointerType`, modifiers, `deltaX/Y/Z`) — never `Object.assign(this, nativeEvent)`. Provides `entity`, `target`, `currentTarget`, `hit`, `point`, `normal`, `distance`, `stopPropagation()`, `stopImmediatePropagation()`, `setPointerCapture()`, `releasePointerCapture()`.
4. **Multi-camera & unified GSplat hit resolution**:
   - Iterate active non-`renderTarget` cameras in **reverse priority order** (highest priority first), checking `camera.rect` containment and stopping at the first opaque camera (`clearColorBuffer === true`).
   - Always use `await picker.getSelectionAsync(...)` (`getSelection` returns `[]` on WebGPU!).
   - Handle heterogeneous hits: `MeshInstance` (`hit.node`) and unified `GSplatComponent` (`hit.entity`, requires `app.scene.gsplat.enableIds = true`).
5. **Exact W3C semantics (per `pointerId`)**:
   - Walk hit `GraphNode.parent` to find innermost registered `EntityNode`, then build the **React host chain** (`node → node.parent`).
   - Hover diff (`prevChain` vs `nextChain`, NCA `nca`): `pointerout` (bubbles to `nca`), `pointerleave` (non-bubbling, inner→outer), `pointerover` (bubbles to `nca`), `pointerenter` (non-bubbling, outer→inner).
   - Pointer capture routes `pointermove` directly to the capturing host without GPU picking.
   - `click` verifies matching `pointerId`, matching `button`, optional drag tolerance (`clickDistance`, default `6px`), and bubbles from the NCA of `pointerdown` and `pointerup` targets (window-level `pointerup`/`pointercancel` listeners clear abandoned presses).
6. **Pluggable `PickingBackend`**:
   - Default `createGpuPicker({ scale?: number })` (tracked in `DeviceResourceTracker`, resized via `ResizeObserver`).
   - `createPhysicsRaycastPicker()`, `createCompositePicker([...])`, `createMockPicker()` (synchronous test hits).
7. **Input devices**: `<Application>` enables `mouse`, `touch`, `keyboard`, and `elementInput` by default in browser (configurable via `input={{ ... }}`), and respects `app.elementInput.hoveredElement` occlusion so 2D PlayCanvas UI buttons don't click through to 3D.

---

## 4. WebGPU StrictMode Lifecycle & Transactional Physics

### `CanvasLifecycleQueue` (`runtime/canvas-lifecycle.ts`)
Eliminates the WebGPU `"context is not configured"` race under React 19 StrictMode:
- Per-canvas state in `WeakMap<HTMLCanvasElement, CanvasSlot>`: `{ chain: Promise<void>, active: { key, appPromise, app, refCount, disposeScheduled } | null }`.
- **StrictMode double-mount (same canvas, same config `key`)**: Mount #1 starts `initWebGpu()` (`refCount = 1`). StrictMode cleanup decrements `refCount` to `0` and schedules teardown in **`queueMicrotask`**. Synchronous Mount #2 runs before the microtask fires, increments `refCount` back to `1`, cancels teardown, and adopts the exact in-flight `appPromise` — **one device init, zero unconfigure**.
- **Real unmount**: microtask runs on `slot.chain`, awaits in-flight init, synchronously unmounts reconciler root first (`updateContainerSync(null, root)`), then calls `app.destroy()`.
- **Config change (`deviceTypes` / `graphicsDeviceOptions`)**: chains `destroy1` then `init2` strictly sequentially on `slot.chain` — overlapping WebGPU configure/unconfigure is impossible.
- **Defaults**: browser `deviceTypes = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2]`, display DPR via `maxPixelRatio` (tracking `matchMedia` + WebGPU `devicerestored`), and optional `holdClockUntilReady` (holds `timeScale = 0` + suspends audio while `<Application fallback>` is active).

### `PhysicsTransaction` & Modern Ammo (`runtime/physics.ts`)
- Physics host nodes (`collision`, `rigidbody`, `joint`) enqueue mutations into `container.physics` and execute once in `resetAfterCommit` in strict topological order:
  1. **Removals**: `joint` → `rigidbody` → `collision` (sorted deepest-first so child shapes detach before parent `compound`). If `<Collision>` detaches while `<RigidBody>` stays mounted on the same entity, disable/remove the body from `dynamicsWorld` first, remove collision, then let body stay safely inactive.
  2. **Additions / Updates**: `collision` (deepest-first; defaults `type="box"`; `type="mesh"` auto-inherits `entity.render?.asset`) → `rigidbody` (creates Ammo body once with final shape) → `joint` (both connected bodies present).
- **Singleton Ammo loader**: accepts `physics={true | { glueUrl, wasmUrl, fallbackUrl, ammo, gravity, fixedTimeStep, maxSubSteps }}`. Reuses existing `globalThis.Ammo` if already present, else loads configured URLs or dynamic `import('sync-ammo')`. Starts **in parallel** with `createGraphicsDevice()`. **Never calls `delete globalThis.Ammo`**.

---

## 5. `react-dom` Boundary, Single-Tree DOM Overlays & Testing

### Context, `<Activity>`, `<StrictMode>` & Suspense Bridging (`dom/bridge.tsx`, `dom/Application.tsx`)
- **Default**: Auto-bridge outer React Contexts, `<Activity>`, and `<StrictMode>` inside an isolated ~40-line adapter powered by `its-fine@^2.1.1` (`FiberProvider` + `useContextBridge` + `useActivityBridge` + `StrictMode` check), so third-party providers that keep their Context private (TanStack Query, React Router, Theme) work with zero config.
- **Escape hatch**: `contexts={[MyCtx]}` (pure public `useContext` bridge — narrows subscriptions and bypasses `its-fine`) or `contexts={false}` (zero bridging for pure external-store apps).
- **Suspense bridge**: `<Application fallback={<Loading />}>` wraps the PlayCanvas root in an internal `<Suspense>` that signals pending state back to `<Application>`'s outer `react-dom` tree so DOM fallbacks (`SplatViewer`'s poster, loading bars) work natively across the reconciler wall.

### Single-Tree DOM Overlays (`<Html>` and `<DomPortal>`)
Screen-space HUDs should normally live *outside* `<Application>` sharing state via a store or lifted state. When DOM must be co-located with 3D entities (`scroll-story` callouts, `annotations`) or portaled from inside `<Application>`:
- `<Application>` creates one `OverlayStore` and renders `<OverlayHost store={overlayStore} />` in the **outer `react-dom` tree** beside `<canvas>`.
- `<Html>` / `<DomPortal>` inside the 3D tree register `{ id, children, target, onSlotRef }` into `OverlayStore`; `<OverlayHost>` renders them via real `ReactDOM.createPortal` **inside the existing `react-dom` tree**.
- **Benefits**: zero extra `ReactDOM.createRoot` instances, automatic inheritance of outer `Theme`/`Tooltip`/`Router` contexts without reverse bridging, and `<Html>` projects `camera.worldToScreen(entity.getPosition(), out)` directly to `el.style.transform = translate3d(...)` on `app.on('postrender')` with **0 React renders per frame** (graceful no-op in headless `createRoot`).

### Three-Tier Vitest Strategy (`testing.ts`)
1. **Tier 1 — Pure Node (`*.node.test.{ts,tsx}`, `@playcanvas/react/testing`)**:
   - `createTestRoot({ strictMode?, systems?, handlers?, picker? })` boots a real `AppBase` on `NullGraphicsDevice` (with layout-stub canvas) + `frameloop="manual"` + `createMockPicker()` + React `act()`.
   - Exposes `app`, `render(jsx)`, `rerender(jsx)`, `unmount()`, `stepFrame(dt)`, `firePointer(type, { hit, ... })`, and deterministic `assets.resolve/reject/progress`.
   - Zero `jsdom`, zero `react-dom`, zero `vi.mock('playcanvas')`, runs in milliseconds.
2. **Tier 2 — `jsdom` (`*.test.{ts,tsx}`)**: Tests `<Application>`, `CanvasLifecycleQueue` StrictMode WebGPU races, `maxPixelRatio`, context bridging, `<Application fallback>`, and Single-Tree `<Html>` / `<DomPortal>`.
3. **Tier 3 — Visual Parity (`packages/examples`)**: Playwright `pnpm compare <slug>` against real WebGPU/WebGL2 rendering, Ammo WASM, Draco/Basis/Meshopt decoders, and GPU picking.
