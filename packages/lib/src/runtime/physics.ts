import { Vec3 } from 'playcanvas';
import type { AppBase, ComponentSystem, Entity, GraphNode } from 'playcanvas';

import { addHostComponent, applyChangedProps, applyInitialProps, restoreAllDefaults } from '../props/apply.ts';
import type { ComponentNode, PhysicsQueueLike, RenderContainer } from '../reconciler/host-types.ts';
import { findNearestEntityNode, isEntityDestroyed, PHYSICS_SYSTEMS } from '../reconciler/node.ts';

export interface PhysicsOptions {
    glueUrl?: string;
    wasmUrl?: string;
    fallbackUrl?: string;
    ammo?: unknown;
    gravity?: readonly [number, number, number] | Vec3;
    fixedTimeStep?: number;
    maxSubSteps?: number;
}

export type PhysicsConfig = boolean | PhysicsOptions;

interface PendingRemoval {
    node: ComponentNode;
    system: string;
    entity: Entity | null;
    component: unknown;
    container: RenderContainer | null;
    adopted: boolean;
    depth: number;
}

interface PendingUpdate {
    changed: Set<string>;
    removed: Set<string>;
}

interface InternalRigidBody {
    enabled: boolean;
    body: unknown;
    _body?: unknown;
    _simulationEnabled?: boolean;
    createBody?: () => void;
    enableSimulation?: () => void;
    disableSimulation?: () => void;
}

interface InternalRigidBodySystem {
    physicsWorld?: {
        destroyBody?: (body: unknown) => void;
    } | null;
    onLibraryLoaded?: () => void;
    gravity: Vec3;
    fixedTimeStep: number;
    maxSubSteps: number;
}

const REMOVAL_ORDER = [...PHYSICS_SYSTEMS].reverse();

let loadingAmmo: Promise<unknown> | undefined;
let loadedAmmo: { source: unknown; value: unknown; promise: Promise<unknown> } | undefined;

function getGlobalAmmo(): unknown {
    return (globalThis as Record<string, unknown>).Ammo;
}

function setGlobalAmmo(instance: unknown): void {
    if (instance !== undefined && instance !== null) {
        (globalThis as Record<string, unknown>).Ammo = instance;
    }
}

function isWasmSupported(): boolean {
    try {
        if (typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function') {
            const mod = new WebAssembly.Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
            if (mod instanceof WebAssembly.Module) {
                return new WebAssembly.Instance(mod) instanceof WebAssembly.Instance;
            }
        }
    } catch {
        // WebAssembly unavailable or blocked by CSP
    }
    return false;
}

function loadScriptTag(url: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
            reject(
                new Error(
                    `@playcanvas/react: Cannot load Ammo script "${url}" outside a browser DOM environment. ` +
                        `Provide physics={{ ammo }} or install "sync-ammo".`
                )
            );
            return;
        }
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`@playcanvas/react: Failed to load Ammo script "${url}".`));
        (document.head ?? document.body ?? document.documentElement).appendChild(script);
    });
}

async function resolveAmmoCandidate(candidate: unknown, wasmUrl?: string): Promise<unknown> {
    let value = await candidate;
    if (typeof value === 'function') {
        const factory = value as (cfg?: Record<string, unknown>) => unknown;
        value = await new Promise<unknown>((resolve, reject) => {
            const invocation = wasmUrl
                ? factory({
                      locateFile: () => wasmUrl,
                      onAbort: (reason?: unknown) => {
                          const detail = reason ? ': ' + String(reason) : '';
                          reject(new Error('@playcanvas/react: Ammo WASM module aborted' + detail + '.'));
                      }
                  })
                : factory();
            Promise.resolve(invocation).then(resolve, reject);
        });
    }
    const finalInstance = value ?? getGlobalAmmo();
    setGlobalAmmo(finalInstance);
    return finalInstance;
}

async function loadAmmoFromUrls(options: PhysicsOptions): Promise<unknown> {
    const useWasm = isWasmSupported() && Boolean(options.glueUrl) && Boolean(options.wasmUrl);
    const scriptUrl = useWasm
        ? options.glueUrl
        : options.glueUrl && !options.wasmUrl
          ? options.glueUrl
          : options.fallbackUrl;

    if (!scriptUrl) {
        throw new Error(
            '@playcanvas/react: Invalid Ammo URL configuration. Provide `glueUrl` + `wasmUrl` (and/or `fallbackUrl`).'
        );
    }

    await loadScriptTag(scriptUrl);

    const raw = getGlobalAmmo();
    if (raw === undefined || raw === null) {
        throw new Error(`@playcanvas/react: Loaded Ammo script "${scriptUrl}", but globalThis.Ammo was not defined.`);
    }

    return resolveAmmoCandidate(raw, useWasm ? options.wasmUrl : undefined);
}

async function loadSyncAmmo(): Promise<unknown> {
    let mod: unknown;
    try {
        // Static dynamic-import specifier so Vite/Rollup resolve optional peer `sync-ammo`
        // into a lazy chunk in browsers while still loading cleanly in Node ESM.
        mod = await import('sync-ammo');
    } catch (err) {
        throw new Error(
            '@playcanvas/react: Failed to load physics engine ("sync-ammo"). ' +
                'Install "sync-ammo" or configure physics={{ glueUrl, wasmUrl }} / physics={{ ammo }}.',
            { cause: err }
        );
    }
    const modRecord = mod as { default?: unknown } | null;
    // Vite/Rollup resolves sync-ammo's `module` field (`export { t as default }`),
    // while Node ESM resolves `main` (`dist/ammo.js`), which installs `globalThis.Ammo`
    // and returns an empty module namespace object.
    const candidate =
        modRecord?.default !== undefined ? modRecord.default : getGlobalAmmo() !== undefined ? getGlobalAmmo() : mod;
    return resolveAmmoCandidate(candidate);
}

/**
 * Loads and initializes Ammo.js once per JS realm via a singleton in-flight promise.
 *
 * Resolution order:
 * 1. Explicit `config.ammo` (if provided).
 * 2. Pre-existing `globalThis.Ammo` (invoking it if it is a factory function).
 * 3. Configured `glueUrl` / `wasmUrl` / `fallbackUrl` scripts.
 * 4. Optional peer dependency dynamic `import('sync-ammo')`.
 *
 * Never calls `delete globalThis.Ammo`.
 */
export function loadAmmo(config?: PhysicsConfig): Promise<unknown> {
    if (loadingAmmo) return loadingAmmo;

    const options = typeof config === 'object' && config !== null ? config : undefined;
    const explicit = options?.ammo !== undefined;
    const source = explicit ? options.ammo : getGlobalAmmo();
    if (
        source != null &&
        loadedAmmo?.value !== undefined &&
        (source === loadedAmmo.value || (explicit && source === loadedAmmo.source))
    ) {
        return loadedAmmo.promise;
    }

    // A ready global is usable immediately and needn't block a subsequent explicit override.
    if (!explicit && source != null && typeof source !== 'function') {
        const promise = Promise.resolve(source);
        loadedAmmo = { source, value: source, promise };
        return promise;
    }

    let loader: Promise<unknown>;
    if (explicit || source != null) {
        loader = resolveAmmoCandidate(source, options?.wasmUrl);
    } else if (options && (options.glueUrl || options.wasmUrl || options.fallbackUrl)) {
        loader = loadAmmoFromUrls(options);
    } else {
        loader = loadSyncAmmo();
    }

    const promise: Promise<unknown> = loader.then(
        (value) => {
            loadingAmmo = undefined;
            loadedAmmo = { source, value, promise };
            return value;
        },
        (error: unknown) => {
            loadingAmmo = undefined;
            throw error;
        }
    );
    loadingAmmo = promise;
    return promise;
}

/**
 * Ensures Ammo.js is loaded and installed on `globalThis.Ammo`.
 */
export function ensureAmmoLoaded(config?: PhysicsConfig): Promise<unknown> {
    return loadAmmo(config);
}

/**
 * Applies `PhysicsOptions` (`gravity`, `fixedTimeStep`, `maxSubSteps`) onto `app.systems.rigidbody`
 * and initializes the Ammo physics world if `globalThis.Ammo` is already loaded.
 */
export function configurePhysicsSystem(app: AppBase, config?: PhysicsConfig): void {
    const rbSystem = app.systems?.rigidbody as unknown as InternalRigidBodySystem | undefined;
    if (!rbSystem) {
        return;
    }

    if (typeof config === 'object' && config !== null) {
        if (config.gravity !== undefined) {
            if (config.gravity instanceof Vec3) {
                rbSystem.gravity.copy(config.gravity);
            } else {
                rbSystem.gravity.set(config.gravity[0], config.gravity[1], config.gravity[2]);
            }
        }
        if (config.fixedTimeStep !== undefined) {
            rbSystem.fixedTimeStep = config.fixedTimeStep;
        }
        if (config.maxSubSteps !== undefined) {
            rbSystem.maxSubSteps = config.maxSubSteps;
        }
    }

    const globalAmmo = getGlobalAmmo();
    if (!rbSystem.physicsWorld && globalAmmo !== undefined && globalAmmo !== null && typeof globalAmmo !== 'function') {
        rbSystem.onLibraryLoaded?.();
    }
}

function resolveNodeEntity(node: ComponentNode): Entity | null {
    const target = node.target as { entity?: Entity } | null;
    return findNearestEntityNode(node.parent)?.target ?? target?.entity ?? null;
}

function getEntityDepth(entity: GraphNode | null): number {
    let depth = 0;
    let cur = entity?.parent ?? null;
    while (cur !== null) {
        depth++;
        cur = cur.parent;
    }
    return depth;
}

function getComponentOnEntity(entity: Entity, system: string): unknown {
    return (entity.c as unknown as Record<string, unknown>)[system];
}

function disableRigidBodyBeforeCollisionRemoval(entity: Entity, app: AppBase): void {
    const rb = entity.rigidbody as unknown as InternalRigidBody | undefined;
    if (!rb) {
        return;
    }
    // WORKAROUND(playcanvas): CollisionComponentSystem.onBeforeRemove destroys the Ammo
    // btCollisionShape before onRemove disables the rigidbody simulation. Remove the body
    // from dynamicsWorld (and release the native body referencing the shape) first so the
    // live rigidbody remains safely inactive without a dangling shape pointer.
    if (typeof rb.disableSimulation === 'function') {
        rb.disableSimulation();
    } else {
        rb.enabled = false;
    }

    const rbSystem = app.systems?.rigidbody as unknown as InternalRigidBodySystem | undefined;
    if (rb._body && rbSystem?.physicsWorld?.destroyBody) {
        rbSystem.physicsWorld.destroyBody(rb._body);
        rb.body = null;
    }
}

/**
 * Batches physics component mutations (`collision`, `rigidbody`, `joint`) across a single
 * React commit and executes them in strict topological order during `resetAfterCommit`:
 *
 * 1. Removals: `joint` -> `rigidbody` -> `collision` (deepest-first per system).
 * 2. Additions: `collision` (deepest-first) -> `rigidbody` -> `joint`.
 * 3. Updates: `collision` -> `rigidbody` -> `joint`.
 */
export class PhysicsTransaction implements PhysicsQueueLike {
    readonly app: AppBase;
    private readonly pendingAdds = new Set<ComponentNode>();
    private readonly pendingUpdates = new Map<ComponentNode, PendingUpdate>();
    private readonly pendingRemovals: PendingRemoval[] = [];
    private readonly deferredEntityDestroys: { entity: Entity; container: RenderContainer }[] = [];

    constructor(app: AppBase) {
        this.app = app;
    }

    enqueueAdd(node: ComponentNode): void {
        this.pendingAdds.add(node);
    }

    enqueueUpdate(node: ComponentNode, changedKeys: string[], removedKeys: string[]): void {
        // A node queued for add in the same commit will be created directly with its latest props.
        if (this.pendingAdds.has(node)) {
            return;
        }
        let entry = this.pendingUpdates.get(node);
        if (!entry) {
            entry = { changed: new Set<string>(), removed: new Set<string>() };
            this.pendingUpdates.set(node, entry);
        }
        for (const key of changedKeys) {
            entry.changed.add(key);
            entry.removed.delete(key);
        }
        for (const key of removedKeys) {
            entry.removed.add(key);
            entry.changed.delete(key);
        }
    }

    enqueueRemove(node: ComponentNode): void {
        this.pendingUpdates.delete(node);

        // If added and removed within the same commit before flush, cancel both.
        if (this.pendingAdds.delete(node)) {
            return;
        }

        // Capture entity, component, container, and depth synchronously because `unmountSubtree`
        // nulls out `node.parent`, `node.target`, and `node.container` right after this call.
        const entity = resolveNodeEntity(node);
        this.pendingRemovals.push({
            node,
            system: node.system,
            entity,
            component: node.target,
            container: node.container,
            adopted: node.adopted,
            depth: getEntityDepth(entity)
        });
    }

    deferEntityDestroy(entity: Entity, container: RenderContainer): boolean {
        if (this.pendingRemovals.length === 0) {
            return false;
        }
        this.deferredEntityDestroys.push({ entity, container });
        return true;
    }

    flush(): void {
        if (
            this.pendingRemovals.length === 0 &&
            this.deferredEntityDestroys.length === 0 &&
            this.pendingAdds.size === 0 &&
            this.pendingUpdates.size === 0
        ) {
            return;
        }

        // Ensure AmmoPhysicsWorld is initialized if Ammo is already available on globalThis.
        configurePhysicsSystem(this.app);

        const removals = this.pendingRemovals.splice(0);
        const deferredDestroys = this.deferredEntityDestroys.splice(0);
        const adds = Array.from(this.pendingAdds);
        this.pendingAdds.clear();
        const updates = Array.from(this.pendingUpdates.entries());
        this.pendingUpdates.clear();

        this.flushRemovals(removals);
        for (const { entity, container } of deferredDestroys) {
            if (!isEntityDestroyed(entity, container)) {
                container.destroyedEntities.add(entity);
                entity.destroy();
            }
        }
        this.flushAdditions(adds);
        this.flushUpdates(updates);
    }

    private flushRemovals(removals: PendingRemoval[]): void {
        if (!removals.length) return;
        // Child shapes must detach before a parent compound collider is removed.
        removals.sort((a, b) => b.depth - a.depth);
        for (const system of REMOVAL_ORDER) {
            for (const { node, system: name, entity, component, container, adopted } of removals) {
                if (name !== system || !entity || isEntityDestroyed(entity, container)) continue;
                if (!component || getComponentOnEntity(entity, system) !== component) continue;

                if (adopted) {
                    restoreAllDefaults(node, component);
                } else {
                    if (system === 'collision') disableRigidBodyBeforeCollisionRemoval(entity, this.app);
                    entity.removeComponent(system);
                }
            }
        }
    }

    private flushAdditions(adds: ComponentNode[]): void {
        if (!adds.length) return;
        const systems = this.app.systems as unknown as Record<string, ComponentSystem | undefined>;
        for (const name of PHYSICS_SYSTEMS) {
            const system = systems[name];
            if (!system) continue;
            const bucket: { node: ComponentNode; entity: Entity; depth: number }[] = [];
            for (const node of adds) {
                if (node.system !== name || !node.mounted || node.orphaned) continue;
                const entity = resolveNodeEntity(node);
                if (!entity || isEntityDestroyed(entity, node.container)) continue;
                bucket.push({ node, entity, depth: name === 'collision' ? getEntityDepth(entity) : 0 });
            }

            // Child shapes must exist when the parent compound collider initializes.
            if (name === 'collision') bucket.sort((a, b) => b.depth - a.depth);
            for (const { node, entity } of bucket) {
                if (node.adopted) {
                    if (node.target && typeof node.target === 'object') {
                        applyInitialProps(node, node.target, node.props);
                        if (node.hiddenByActivity) (node.target as { enabled: boolean }).enabled = false;
                    }
                } else {
                    addHostComponent(node, entity, system);
                }
            }
        }
    }

    private flushUpdates(updates: [ComponentNode, PendingUpdate][]): void {
        for (const system of PHYSICS_SYSTEMS) {
            for (const [node, diff] of updates) {
                if (node.system !== system || !node.mounted || node.orphaned) continue;
                if (node.removedAdopted || node.target === null) continue;
                const entity = resolveNodeEntity(node);
                if (!entity || isEntityDestroyed(entity, node.container)) continue;
                if (getComponentOnEntity(entity, system) !== node.target) continue;
                this.applyQueuedUpdate(node, entity, diff);
            }
        }
    }

    private applyQueuedUpdate(node: ComponentNode, entity: Entity, diff: PendingUpdate): void {
        // Activity may have hidden the node between enqueue and resetAfterCommit.
        if (node.hiddenByActivity) {
            diff.changed.delete('enabled');
            diff.removed.delete('enabled');
        }
        const changed: string[] = [];
        const removed = [...diff.removed];
        for (const key of diff.changed) {
            if (node.props[key] === undefined) removed.push(key);
            else changed.push(key);
        }
        const count = changed.length + removed.length;
        if (!count) return;

        const hasShapeChange = count > 1 || (changed[0] ?? removed[0]) !== 'enabled';
        const liveRigidBody =
            node.system === 'collision' && hasShapeChange
                ? (entity.rigidbody as unknown as InternalRigidBody | undefined)
                : undefined;

        // PlayCanvas frees the old shape before disabling the body in recreateBody().
        // Disable it first so a live Ammo rigidbody never points at freed memory.
        liveRigidBody?.disableSimulation?.();
        applyChangedProps(node, node.props, changed, removed);

        if (liveRigidBody && !isEntityDestroyed(entity, node.container)) {
            const shape = entity.collision?.shape;
            if (shape && entity.enabled && liveRigidBody.enabled && !liveRigidBody._simulationEnabled) {
                liveRigidBody.createBody?.();
                liveRigidBody.enableSimulation?.();
            }
        }
    }
}
