# Reconciler Core Specification (`reconciler/*`)

Primary-source contract verified against `react@19.3.1`, `react-reconciler@0.34.0`, `@types/react-reconciler@0.34.1`, and `playcanvas@2.24.3/2.24.4`.

---

## React 19 Reconciler Version Coupling

Every `react-reconciler` minor binds tightly to React's `React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE`:

| `react-reconciler` | Paired React Minor | Key `HostConfig` Delta |
|---|---|---|
| `0.31.0` | `19.0.x` | `prepareUpdate` removed; `commitUpdate(instance, type, prevProps, nextProps, handle)`; 10-arg `createContainer`; 0-arg `injectIntoDevTools()`. |
| `0.32.0` | `19.1.x` | Added required `trackSchedulerEvent`, ViewTransition & FragmentInstance hooks. |
| `0.33.0` | `19.2.x` | `<Activity>` GA; **breaking 11-arg `createContainer`** (arg 10 is `onDefaultTransitionIndicator`, shifting `transitionCallbacks` to arg 11); added `maySuspendCommitOnUpdate`, `maySuspendCommitInSyncRender`, `getSuspendedCommitReason`. |
| **`0.34.0`** | **`19.3.x`** | Added `addViewTransitionFinishedListener`. |

**Cross-minor pitfall (if widening peer range below `19.3`):** `react-reconciler@0.34.0` checks `null !== transition.types`; on React `19.0–19.2`, `transition.types` is `undefined`, throwing inside `startTransition`. If GA must support `>=19.2 <19.4`, pre-bundle `react-reconciler@0.34.0` at library build time with a 1-line `null !==` → `null !=` patch on `transition.types` and static ESM exports for `react-reconciler/constants` (following R3F 9.5+). Otherwise declare `peerDependencies.react: "^19.3.0"`.

**Transitive `@types/react-reconciler` pitfall:** `its-fine@2.1.1` pulls `@types/react-reconciler@^0.28.9`. Pin `@types/react-reconciler@^0.34.1` in `packages/lib` `devDependencies` and keep `react-reconciler` types out of public `.d.ts` files.

---

## Required `HostConfig` Surface (`react-reconciler@0.34.0`)

Set these flags and fields on `HostConfig`:

```ts
supportsMutation: true,
supportsPersistence: false,
supportsHydration: false,
isPrimaryRenderer: false,       // react-dom stays primary so context slots (_currentValue2) never collide
supportsMicrotasks: true,
scheduleMicrotask: typeof queueMicrotask === 'function' ? queueMicrotask : (cb) => Promise.resolve().then(cb),
scheduleTimeout: setTimeout,
cancelTimeout: clearTimeout,
noTimeout: -1,
rendererPackageName: '@playcanvas/react',
rendererVersion: PKG_VERSION,
extraDevToolsConfig: null,
NotPendingTransition: null,
HostTransitionContext: createContext<null>(null),
```

**Priority APIs** (import constants from `react-reconciler/constants`):
- Track `let currentUpdatePriority = NoEventPriority`.
- Implement `setCurrentUpdatePriority(p)`, `getCurrentUpdatePriority()`, and `resolveUpdatePriority()` (return `currentUpdatePriority` when non-zero; map discrete pointer/click/key events to `DiscreteEventPriority`, pointermove/wheel to `ContinuousEventPriority`, fallback `DefaultEventPriority`).
- Wrap `PointerManager` discrete dispatches (`pointerdown`, `click`) with `DiscreteEventPriority` and move/wheel with `ContinuousEventPriority`.

**Required React 19.2/19.3 stubs** (prevent crashes if user trees contain `<ViewTransition>`, Fragment refs, or profiling):
- Commit suspension: `maySuspendCommit: () => false`, `maySuspendCommitOnUpdate: () => false`, `maySuspendCommitInSyncRender: () => false`, `preloadInstance: () => true`, `startSuspendingCommit: () => null`, `suspendInstance: () => {}`, `waitForCommitToBeReady: () => null`, `getSuspendedCommitReason: () => null`.
- Scheduler / events / forms: `trackSchedulerEvent: () => {}`, `resolveEventType: () => null`, `resolveEventTimeStamp: () => -1.1`, `shouldAttemptEagerTransition: () => false`, `requestPostPaintCallback: () => {}`, `resetFormInstance: () => {}`, `shouldSetTextContent: () => false`, `createTextInstance` (throw helpful dev error — raw text is invalid in 3D trees; use `<Element type="text" text="..." />` or `<DomPortal>`).
- ViewTransition & FragmentInstance: stub `createViewTransitionInstance`, `applyViewTransitionName`, `restoreViewTransitionName`, `cancelViewTransitionName`, `measureInstance`, `suspendOnActiveViewTransition`, `createFragmentInstance`, `updateFragmentInstanceFiber`, `commitNewChildToFragmentInstance`, `deleteChildFromFragmentInstance`, `stopViewTransition`. In `startViewTransition(_r, _t, mut, layout, _s, _f, finished, spawned)` run `mut(); layout(); finished?.(); spawned(); return null;` synchronously; in `addViewTransitionFinishedListener(_t, cb)` call `cb()` immediately.

**`createContainer` (11 args in `0.33+`) & DevTools:**
```ts
const fiberRoot = reconciler.createContainer(
    container,
    ConcurrentRoot,            // ALWAYS ConcurrentRoot (1), never LegacyRoot (0)
    null,                      // hydrationCallbacks
    false,                     // isStrictMode (inherited via bridge / explicit <StrictMode>)
    null,                      // concurrentUpdatesByDefaultOverride
    '',                        // identifierPrefix
    onUncaughtError,
    onCaughtError,
    onRecoverableError,
    () => {},                  // arg 10: onDefaultTransitionIndicator (NEW in 0.33+)
    null                       // arg 11: transitionCallbacks
);
// Call ONCE at reconciler module init with 0 arguments:
reconciler.injectIntoDevTools();
```

**Synchronous mount & teardown:**
- Use `reconciler.updateContainerSync(element, root, null, cb); reconciler.flushSyncWork();` for initial mount and final `unmount()` (`element = null`), and `reconciler.updateContainer(...)` for concurrent updates.
- Expose `flushSync` via `reconciler.flushSyncFromReconciler`.

---

## The 6 Internal Host Archetypes

Never expose these in `JSX.IntrinsicElements`. All public components render one of these 6 tags via `createElement`:

```ts
export const HOST_ENTITY    = 'pc-entity'    as const; // pc.Entity (owned or adopted GLB/external node)
export const HOST_COMPONENT = 'pc-component' as const; // any pc.ComponentSystem ('camera', 'light', ...)
export const HOST_SCRIPT    = 'pc-script'    as const; // pc.Script instance (ref-counts entity.script)
export const HOST_SUBITEM   = 'pc-subitem'   as const; // nested sub-objects (SoundSlot, SpriteClip, AnimClip/Layer)
export const HOST_SINGLETON = 'pc-singleton' as const; // app.scene | scene.sky | scene.fog | scene.lighting
export const HOST_RESOURCE  = 'pc-resource'  as const; // StandardMaterial | ShaderMaterial | Texture | custom
```

### Monomorphic `HostNode` & `RenderContainer`

Keep all reconciler instances in a single-shape union (`HostNode`) so `getPublicInstance(node)` uniformly returns `node.target` (raw `pc.Entity`, `pc.CameraComponent`, `pc.SoundSlot`, `MyScript`, `pc.StandardMaterial`):

- **Shared fields on every `HostNode`**: `kind`, `descriptorKey`, `target: unknown`, `parent: HostNode | null`, `children: HostNode[]`, `props`, `mounted: boolean`, `container: RenderContainer | null`, `defaults: Map<string, unknown> | null`, `mathPool: Map<string, unknown> | null`, `hiddenByActivity: boolean`, `userEnabled: boolean`.
- **`EntityNode` extras**: `owned: boolean` (`true` = `destroy()` on unmount; `false` = adopted GLB/portal entity), `componentOwners: Map<string, ComponentNode>`, `scriptOwners: Map<string, ScriptNode>`, `ownsScriptComponent: boolean`, `scriptRefCount: number`, `pointerHandlers`, optional `resolveEntity` / `onCustomMount` / `onCustomUpdate` / `onUnmount` hooks (used by `<Model>` and `<Node>`).
- **`ComponentNode` extras**: `system: string`, `adopted: boolean` (patching preexisting GLB component), `orphaned: boolean` (duplicate React owner collision), `removedAdopted: boolean`.
- **`ScriptNode` extras**: `scriptClass`, `orphaned: boolean`.
- **`SubItemNode` extras**: `adapter: SubItemAdapter<TParent, TItem>` (`attach`, `update`, `detach`).
- **`SingletonNode` extras**: `slot: 'scene' | 'sky' | 'fog' | 'lighting'`, `orphaned: boolean`.
- **`ResourceNode` extras**: `construct(app, props)`, `dispose?(target)`, `afterUpdate?(target)`, `attach: string | ((parent, res) => (() => void) | void)`, `detachCleanup`, `untrackDevice`.

**Unified `RenderContainer`** (used identically by `createRoot(app)` AND `createPortal(children, existingEntity)`):
- `{ app, rootEntity, rootNode (adopted EntityNode wrapping rootEntity), isPortal, scheduler, physics, pointer, deviceTracker, singletons, pendingActivations, dirtyResources, mutatedInCommit, inCommit }`.
- Because main roots and entity portals share the exact same `RenderContainer` shape, `appendChildToContainer` / `insertInContainerBefore` / `removeChildFromContainer` delegate directly to the same logic as `appendChild` / `insertBefore` / `removeChild` on `container.rootNode`.

---

## Pure `completeWork` + Top-Down Commit Materialization

In Concurrent Mode / Suspense, React can run `createInstance` and `appendInitialChild` (`completeWork`) and then discard the tree without calling `removeChild` or `detachDeletedInstance`. Creating PlayCanvas objects during `completeWork` leaks GPU resources, physics bodies, and `autoPlay` audio.

### Exact Lifecycle Flow

1. **Render Phase (`completeWork`) — 100% pure JS, zero PlayCanvas calls:**
   - `createInstance(type, props)`: allocates `HostNode` with `target = null`, `mounted = false`, `children = []`.
   - `appendInitialChild(parent, child)`: pushes `child` into `parent.children` and sets `child.parent = parent`.
   - `finalizeInitialChildren`: returns `false`.
2. **Commit Mutation Phase (`prepareForCommit` → mutations):**
   - `prepareForCommit(container)`: sets `container.inCommit = true`, `container.mutatedInCommit = false`.
   - `appendChildToContainer(container, child)` / `appendChild(parent, child)` / `insertBefore(parent, child, before)`:
     - Links `child` into `parent.children` at the target position.
     - If `parent.mounted` (always `true` for `container.rootNode`), immediately runs **`mountSubtree(child, parent, container)` TOP-DOWN**:
       1. **`pc-entity`**: creates `new Entity(name, app)` (or calls `resolveEntity` for `<Model>`/`<Node>`). For owned top-level roots entering this commit, initially sets `entity.enabled = false` and pushes to `container.pendingActivations` (preventing premature `autoPlay` sound or `Script.initialize()` if `<Activity mode="hidden">` calls `hideInstance` later in the same commit). Inserts into PlayCanvas parent via `addChild` / `insertChild`. Applies initial props. Registers with `PointerManager` if handlers exist.
       2. **Pass 1 over `node.children` — `pc-component`**: attaches components to `entity` (or queues `collision`/`rigidbody`/`joint` into `container.physics`). Handles duplicate React owners (marks second `orphaned = true`, logs dev error, never mutates or removes first owner's component) and GLB adoption (`owned === false && entity.c[system]` → snapshots before overwriting and restores on unmount without removing component).
       3. **Pass 2 — `pc-subitem` & `pc-resource`**: materializes `<Sound.Slot>`, `<Sprite.Clip>`, `<Anim.Clip>`, `<StandardMaterial>`, `<ShaderMaterial>` now that their parent component exists synchronously on commit 1. Registers GPU resources with `container.deviceTracker`.
       4. **Pass 3 — `pc-script`**: materializes scripts **strictly after sibling components** (PlayCanvas's `CameraControls` constructor checks `this.entity.camera` immediately!). Auto-creates `entity.script` if absent (tracking `ownsScriptComponent` + `scriptRefCount`), computes ordinal `ind` among sibling `ScriptNode`s, calls `entity.script.create(ScriptClass, { properties, enabled, ind, preloading: false })`.
       5. **Pass 4 — nested `pc-entity` & `pc-singleton`**: recurses top-down.
   - `hideInstance(node)` (called during Commit Mutation Phase by `<Activity mode="hidden">` or `<Suspense>`):
     - Sets `node.hiddenByActivity = true`.
     - For `pc-entity`: sets `entity.enabled = false` (PlayCanvas disables the entire descendant subtree while preserving each child's own `_enabled`).
     - For `pc-component` / `pc-script`: sets `target.enabled = false`.
   - `unhideInstance(node, props)`:
     - Sets `node.hiddenByActivity = false`, restores `target.enabled = node.userEnabled` (respecting any `enabled` prop changes that occurred while hidden).
3. **Commit Reset (`resetAfterCommit(container)`):**
   1. `container.physics.flush()` — runs topological physics teardown & creation.
   2. Flush `container.dirtyResources` — runs batched `material.update()` once per mutated material.
   3. Walk `container.pendingActivations`: for each `entityNode` where `!entityNode.hiddenByActivity`, set `entity.enabled = entityNode.userEnabled`.
   4. Clear `inCommit = false`; if `container.mutatedInCommit`, clear flag and call `container.scheduler.invalidate(1)`.
4. **Commit Layout Phase (`commitAttachRef`):**
   - Runs strictly *after* Mutation Phase, so `getPublicInstance(node)` returns live `node.target` for every `<Entity>`, `<Camera>`, `<Sound.Slot>`, `<Script>`, `<Node>`, and `<StandardMaterial>` on frame 1 — and React 19 ref cleanup callbacks (`ref={(el) => () => cleanup()}`) work automatically.

---

## Verified PlayCanvas 2.24 Engine Invariants for `HostConfig`

1. **`entity.addComponent(type, data)` mutates `data` in place**: `RenderComponentSystem`, `ModelComponentSystem`, and `GSplatComponentSystem` mutate `_data.batchGroupId` and `_data.layers`. Always pass a shallow copy `{ ...initData }`, never frozen React `props`.
2. **`GraphNode.removeChild(child)` does NOT disable `child`**: Detached entities keep `enabled === true` and their lights, cameras, scripts, rigidbodies, and sounds keep running. In `removeChild`:
   - Unmount `node` bottom-up (detach pointers, restore adopted props, queue physics removals, detach resources/sub-items, decrement `scriptRefCount` and remove `entity.script` only if `ownsScriptComponent && scriptRefCount === 0`).
   - For owned `EntityNode`: call `entity.destroy()` (guarding against double-destroy with a `WeakSet<Entity>` since `parent.destroy()` recursively destroys descendants).
   - For adopted `EntityNode` (`<Node>` / portal target): restore snapshotted properties and **never** call `entity.destroy()`.
3. **`GraphNode.insertChild(node, index)` calls `node.remove()` BEFORE `splice(index, 0, node)`**, AND **`SpriteComponent` injects a hidden unnamed `GraphNode` into `entity.children`**:
   - Never assume React child index equals `entity.children` index.
   - In `insertBefore(parent, child, beforeChild)`: scan forward in `parent.children` from `beforeChild` to find the next mounted `EntityNode` `anchor`. If `child.target.parent === parent.target`, call `parent.target.removeChild(child.target)` **first**, then compute `idx = anchor ? parent.target.children.indexOf(anchor.target) : parent.target.children.length`, then call `parent.target.insertChild(child.target, idx)`.
   - When reordering `<Script>` siblings in `insertBefore`, call `entity.script.move(scriptClass, newScriptIndex)`.
4. **Multi-app isolation**: Always pass `app` explicitly to `new Entity(name, app)` — never rely on PlayCanvas's global `getApplication()` singleton.
5. **No deprecated `entity.getGuid()`**: Use `entity.guid` (or object identity in `WeakMap<GraphNode, EntityNode>` — zero lazy UUID generation needed!).
6. **StrictMode safety**: `createInstance` / `appendChildToContainer` run once per committed mount; ref callbacks and `useLayoutEffect`/`useEffect` replay (`mount → cleanup → mount`); `useInsertionEffect` runs once and stays alive across `<Activity mode="hidden">`.
7. **`createPortal(children, targetEntity, key?)`**:
   - Call `reconciler.createPortal(children, portalContainer, null, key)` where `portalContainer` wraps `targetEntity` in an adopted (`owned: false`) `EntityNode` and inherits `app`, `scheduler`, `physics`, `pointer`, and `deviceTracker` from the parent root container.
   - `preparePortalMount(container)`: idempotent setup ensuring `container.rootNode.mounted = true`.
   - Unmounting the portal removes only React-added children and restores adopted overrides, leaving `targetEntity` intact.
