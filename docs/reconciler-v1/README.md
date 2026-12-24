# `@playcanvas/react` 1.0 — Greenfield React Reconciler Blueprint

This folder is the architectural spec and execution plan for rewriting `@playcanvas/react` from scratch as a clean-break **1.0** release backed by React 19's `react-reconciler`.

The rewrite abandons v0.x's `react-dom` + `useLayoutEffect` + mock-`NullApplication` architecture and targets a high-performance, low-maintenance, AI-legible ECS renderer.

---

## Changed Since This Was Written

This plan has been carried out, and parts of it were then removed. Where the phases below disagree with this list, the list is right. Do not bring these back:

- **Presets, `<AppBase>` and the `/core` entry point.** Users had to know which systems their scene needs, including the ones a script adds, and a missing one failed without a word in production. `<Application>` now creates the engine's own `Application`, which has them all. `splatPreset` saved 19% (120 KB gzip), not the 35–45% aimed for. An app that needs a smaller build can create an `AppBase` with the systems it wants and pass it to `createRoot()`.
- **`<Html>`, `<Nodes>`, `<Component>`, `<Resource>`, `useAppEvent`, `usePhysics`, `useStore`, `useStoreApi`, `ensureAmmoLoaded`, `getDeviceTracker`, `getAssetCache`, `PointerManager`, `configurePhysicsSystem`, and reconciler internals from `index.ts`.** Replaced `getDeviceTracker` with `useResource`, `getAssetCache` progress subscriptions with `<Application onLoadingProgress>`, and custom-root low-level wiring with `createRoot(app, { pointer, physics, frameloop })` + `loadAmmo()`. Public `PlayCanvasRoot` exposes only `{ app, render, unmount, invalidate, advance }`.
- **`pickOnFrame`, `pickingBackend`, `contexts`, `input`, `holdClockUntilReady`** on `<Application>`, and every picking backend but the one on the GPU. Nothing used them.
- **Asset cache keys that include options, and `gcTime`.** The engine keeps one resource per type and URL, so two sets of options shared a texture and unloaded it for each other.
- **Discarding hover picks that are out of date.** While the pointer keeps moving they all are, so hover never fired.

And one rule was added: **development may warn, but must not behave differently from production.** See `dev-prod-parity.node.test.tsx`.

---

## Locked Architectural Decisions

1. **Clean-break 1.0**: Zero brownfield carry-over from v0.x (`packages/lib/src` is replaced cleanly on the `react-reconciler` branch).
2. **Platform floors**:
   - `react >= 19.3.0 < 19.4.0` paired with `react-reconciler@^0.34.0` (`@types/react-reconciler@^0.34.1`). *(If GA widens peer range to `19.0–19.2`, see the vendoring patch note in [`reconciler-core.md`](./reconciler-core.md#react-19-reconciler-version-coupling).)*
   - `playcanvas >= 2.24.0` (native `ComponentMap` / `ComponentOptions<K>`, `entity.guid`, `GSplat.unified = true` default, `JointComponent`, WebGPU `Picker.getSelectionAsync`).
   - `react-dom` is a peer dependency, for `<Application>` and `<DomPortal>`.
3. **Host model**: **6 private internal host archetypes** (`pc-entity`, `pc-component`, `pc-script`, `pc-subitem`, `pc-singleton`, `pc-resource`) behind **tree-shakeable PascalCase React 19 components** + extension factories (`createComponent`, `createResource`, `createPortal`). Global `JSX.IntrinsicElements` stays untouched (zero HTML `<script>` / `<button>` collisions, full TypeScript generics).
4. **Render / Commit split**: `completeWork` (`createInstance`, `appendInitialChild`) builds pure JS `HostNode` trees with zero PlayCanvas side effects; engine materialization runs **top-down** when attaching to a committed root/portal in `appendChildToContainer` / `appendChild`, and newly mounted roots activate in `resetAfterCommit` after `<Activity>` hiding and `PhysicsTransaction` flushing.
5. **Zero import-time side effects**: `"sideEffects": false` is enforced — delete `getStaticNullApplication()` and eager CDN `dracoInitialize()`. All runtime engine instantiation happens only inside an active app root.
6. **Two package entrypoints**:
   - `@playcanvas/react` — batteries-included `<Application>`, all components, hooks, `<DomPortal>`, `createRoot(app)`.
   - `@playcanvas/react/testing` — `createTestRoot()` running real `AppBase` + `NullGraphicsDevice` + React `act()` in plain Node Vitest.

---

## Reference Docs (Read on Demand by Branch)

Read only the reference file matching the area you are implementing:

| File | Reach for this when working on… |
|---|---|
| [`reconciler-core.md`](./reconciler-core.md) | `HostConfig`, `react-reconciler@0.34` hooks/stubs, the 6 `HostNode` archetypes, top-down commit materialization, `insertBefore` / `removeChild` / `Activity` / `StrictMode` invariants, `createRoot`, `createPortal`. |
| [`props-and-runtime.md`](./props-and-runtime.md) | `commitUpdate` prop diffing, `propValuesEqual`, zero-GC color/math writers (`copyOnSet`/`refInPlace`/`refPingPong`), lazy default restoration, the surgical PlayCanvas `DESCRIPTORS` table, `__DEV__` warnings, `FrameScheduler` (`frameloop`), `useUpdate`, `AppStore`. |
| [`api-and-types.md`](./api-and-types.md) | Public exports, TypeScript derivation from PlayCanvas 2.24 `ComponentOptions<K>`, `<Component>` / `<Resource>` factories, generic `<Script<T>>` + ESM script types, compound sub-items (`Sound.Slot`, `Sprite.Clip`, `Anim.Clip`), Scene singletons, Material API. |
| [`subsystems.md`](./subsystems.md) | Suspense `AssetCache` & lazy decoders, `<Model>` / `<Node>` GLB adoption & portals, demand-driven `PointerManager`, `CanvasLifecycleQueue` (WebGPU StrictMode fix), `PhysicsTransaction` & Ammo loading, `react-dom` context bridge + Single-Tree `<DomPortal>` tunnel, SSR & 3-tier Vitest harness. |

---

## Target Module Layout (`packages/lib/src/`)

```text
packages/lib/src/
  index.ts                   # @playcanvas/react
  testing.ts                 # @playcanvas/react/testing
  reconciler/                # host-types.ts, mount.ts, reconciler.ts, create-root.ts
  props/                     # env.ts, equality.ts, color.ts, math.ts, descriptors.ts, apply.ts
  runtime/                   # store.ts, scheduler.ts, frame-loop.ts, device-tracker.ts,
                             # physics.ts, pointer.ts, canvas-lifecycle.ts, max-pixel-ratio.ts
  assets/                    # cache.ts, decoders.ts, hooks.ts
  types/                     # props.ts, components.ts, scripts.ts, events.ts
  components/                # factory.ts, Entity.ts, Script.ts, components.ts, Scene.ts, Material.ts, Model.ts
  dom/                       # overlay-store.ts, DomPortal.tsx, bridge.tsx, CanvasRuntime.tsx, Application.tsx
  hooks/                     # index.ts (useApp, useInvalidate, useAdvance, useUpdate, useResource) & use-resource.ts
  __tests__/                 # *.node.test.tsx (pure Node + NullGraphicsDevice) & *.test.tsx (jsdom DOM boundary)
```

---

## Execution Phases & Completion Criteria

Work phases strictly in order. Do not advance to the next phase until every completion check in the current phase passes.

### Phase 1 — Reconciler Core, Props Engine, Scheduler & Testing Harness
**Build:**
- Update `packages/lib/package.json` (`1.0.0-alpha.0`, `react-reconciler@^0.34.0`, `@types/react-reconciler@^0.34.1`, `its-fine@^2.1.1`, `react@^19.3.1`, `playcanvas@^2.24.4`, exports `.` / `./core` / `./testing`, `"sideEffects": false`).
- Update `packages/lib/vitest.config.ts` so `*.node.test.{ts,tsx}` runs in the `node` project without `jsdom` or `vi.mock('playcanvas')`.
- Implement `reconciler/*`, `props/*`, `runtime/{store,scheduler,frame-loop,device-tracker,presets}.ts`, and `testing.ts` (`createTestRoot()`).

**Done when:**
- Importing `@playcanvas/react/core` in plain Node executes zero PlayCanvas constructors and touches zero DOM globals (verified by a `.node.test.ts` SSR test).
- Pure-Node Vitest suites prove:
  - All 6 host archetypes mount top-down, attach refs on frame 1 (including React 19 ref cleanup callbacks), and clean up completely on unmount.
  - Aborted concurrent renders / Suspense restarts leak zero PlayCanvas entities, components, or GPU resources.
  - `insertBefore` preserves exact sibling order even when `SpriteComponent` injects hidden `GraphNode`s.
  - Inline tuples (`position={[0, 1, 0]}`) never clobber script-mutated transforms on parent re-render.
  - `Light.color` and `Light.cookieOffset` do not alias across sibling lights and never skip updates.
  - Removing a prop restores the lazily snapshotted default (including across `Element.type` `'text' ↔ 'image'` switches).
  - `<Activity mode="hidden">` disables entities/components without popping `autoPlay` audio or firing `Script.initialize()`, and restores `userEnabled` when visible.
  - `frameloop="demand"` renders 0 frames when a React re-render produces zero PlayCanvas diffs, and wakes on real prop mutation or `invalidate()`.
  - Every test passes under `<StrictMode>`.

### Phase 2 — Typed Public Components, Scripts, Scene Singletons & Materials
**Build:**
- Implement `types/*`, `components/{factory,Entity,Script,components,Scene,Material}.ts`, and `hooks/index.ts`.
- Ship all PlayCanvas 2.24 ECS components — closing every component gap in `packages/examples/STATUS.md`:
  `Camera`, `Light`, `Render`, `GSplat`, `Sound` (+ `Sound.Slot`), `AudioListener`, `Anim` (+ `Anim.Clip`, `Anim.Layer`), `Sprite` (+ `Sprite.Clip`), `ParticleSystem`, `RigidBody`, `Collision`, `Joint`, `Screen`, `Element`, `Button`, `LayoutGroup`, `LayoutChild`, `ScrollView`, `Scrollbar`.
- Ship `<Script<T>>` with `NoInfer<T>` inference (+ optional build step generating `.d.ts` ambient types for `playcanvas/scripts/esm/*.mjs`), `<Scene>`, `<Sky>`, `<Fog>`, `<Environment>`, `<StandardMaterial>`, `<ShaderMaterial>`, and `useMaterial`.

**Done when:**
- `pnpm --filter @playcanvas/react typecheck` and `build` pass with zero errors and strict type tests (`expectTypeOf`) verify:
  - `ComponentProps<'camera'>`, `ComponentProps<'element'>`, `ComponentProps<'gsplat'>`, `ComponentProps<'joint'>` derive from PlayCanvas 2.24 without manual prop lists.
  - `<Script script={MyScript} ... />` rejects typos and infers `ref: Ref<MyScript>`.
  - `<Component type="audiolistener" />` works with zero registration.
- Node tests prove: `<Sound>` + `<Sound.Slot>` mounts in 1 commit with frame-1 ref and without restarting audio on unrelated re-renders; `<Script>` placed *before* `<Camera>` still sees `this.entity.camera` in its constructor; `<Scene>`/`<Sky>`/`<Fog>` snapshot-and-restore on unmount; `<StandardMaterial>` and `useMaterial` apply base `Material` props (`blendType`, `depthWrite`, `flatShading`) and destroy before `graphicsDevice` teardown under StrictMode.

### Phase 3 — Hard Subsystems & `react-dom` Boundary
**Build:**
- Implement `assets/*` (`AssetCache`, lazy decoders, Suspense hooks, `{ lazy: true }`, `useAssetStatus`, `useLoadingProgress`).
- Implement `components/Model.ts` (`<Model>`, `<Node>`, `<Nodes>`, public `createPortal`).
- Implement `runtime/pointer.ts` (`PointerManager`, `PlayCanvasPointerEvent`, GPU/raycast/composite/mock backends).
- Implement `runtime/physics.ts` (`PhysicsTransaction`, modern singleton Ammo loader), `runtime/canvas-lifecycle.ts` (`CanvasLifecycleQueue`), and `runtime/max-pixel-ratio.ts`.
- Implement `dom/*` (`OverlayStore`, `<Html>`, `<DomPortal>`, `bridge.tsx`, `<Application>`, `<ApplicationWithoutCanvas>`), plus `index.ts` and `core.ts`.

**Done when:**
- Node tests prove:
  - `AssetCache` ref-counts leases, survives StrictMode unmount→remount via grace `gcTime` without reloading, distinguishes nested `data` options in cache keys, and supports all PlayCanvas asset types (`json`, `binary`, `animation`, `textureatlas`, `sprite`, etc.).
  - `<Model>` + `<Node>` adopts preexisting GLB components/transforms/materials in 1 commit and restores authored baselines on prop removal and unmount; `createPortal(jsx, entity)` mounts/unmounts only React-owned additions.
  - `PointerManager` allocates zero `Picker` when idle, dispatches `pointerenter`/`leave` (non-bubbling along React host chain), `pointerover`/`out`, drag-tolerant `click`, `stopPropagation()`, and `setPointerCapture()`, and supports sibling `<Node>`s that are parent/child in the GLB.
  - `PhysicsTransaction` removes `joint` → `rigidbody` → `collision` (deepest-first) and adds `collision` → `rigidbody` → `joint` in `resetAfterCommit`, surviving StrictMode and compound colliders in any JSX order.
- `jsdom` tests prove:
  - `CanvasLifecycleQueue` hands off a single async WebGPU device across StrictMode double-mount and serializes `init1 → destroy1 → init2` on config changes (tested with adversarial promise resolution order).
  - Context bridging (`its-fine` auto default, explicit `contexts={[...]}`, and `contexts={false}`), `<Application fallback={...}>`, and Single-Tree `<Html>` / `<DomPortal>` (inheriting outer React context with zero extra `createRoot`s) all pass.
  - `maxPixelRatio` tracks display DPR changes and WebGPU `devicerestored`.
- `pnpm --filter @playcanvas/react lint` and `fmt` pass cleanly.

### Phase 4 — Ecosystem Migration & Visual Verification
**Build:**
- Migrate `packages/blocks` (`SplatViewer` onto `@playcanvas/react/core` + `splatPreset` + `frameloop="demand"` + `<Application fallback={<PosterComponent />}>`).
- Migrate `packages/examples` to 1.0 APIs, deleting obsolete stand-ins (`src/lib/Node.tsx`, `Sky.tsx`, `Material.ts`, `Model.tsx`, `Wasm.tsx`, `nodePointer.ts`) and unblocking previously blocked examples in `packages/examples/STATUS.md` (`physics-joints`, `basic-particles`, `clock-tower`, `sprites`, `robot-arm`, `ui-layout`, `scroll-view`, etc.).
- Update `.playcanvas-react.mdc` and `packages/lib/README.md` for 1.0 + AI migration prompt.

**Done when:**
- `pnpm build`, `pnpm lint`, `pnpm test` pass across all workspace packages.
- Every migrated example in `packages/examples` passes `pnpm compare <slug>` with clean console output.
- Measure `SplatViewer` bundle reduction on `splatPreset` (target: ~35–45% smaller than monolithic `Application`).

---

## Pitfall Ledger (Known Traps Not to Re-Introduce)

- **Workspace pnpm note**: Repo declares `pnpm@12.6.0` (multi-doc lockfile). Do not run pnpm 10 against `pnpm-lock.yaml`; use `pnpm@12.6.0`.
- **Never boot `NullGraphicsDevice` at module import** (v0.x broke SSR, dropped superclass props, and shipped all 23 systems).
- **Never diff against live `instance[key]`** (`origin/apply-props` still clobbered script-animated values and failed on `Color`/`Vec3` vs string/tuple comparisons). Diff `prevProps` vs `nextProps` only.
- **Never mutate frozen React `props` or pass them raw to `entity.addComponent`** (PlayCanvas 2.24 mutates `data` in place on `render`/`model`/`gsplat`).
- **Never call `delete globalThis.Ammo`** (throws on `var Ammo` and breaks multi-canvas apps).
- **Never pass a single shared scratch `Color`/`Vec3` to `Light.color`, `Light.cookieOffset`, `Collision.halfExtents`, or `Button.*Tint`** (PlayCanvas stores object references directly on those setters — see [`props-and-runtime.md`](./props-and-runtime.md#aliasing-safe-math-writes)).
- **Never call `ReactDOM.createRoot` per piece of DOM rendered from the scene** (use the `OverlayStore` tunnel behind `<DomPortal>`).
