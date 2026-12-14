import {
    AppBase,
    DEVICETYPE_WEBGL2,
    DEVICETYPE_WEBGPU,
    ElementInput,
    Keyboard,
    Mouse,
    RESOLUTION_AUTO,
    TouchDevice,
    Vec3,
    createGraphicsDevice
} from 'playcanvas';
import type { AppOptions, GraphicsDevice } from 'playcanvas';

import { attachMaxPixelRatio } from './max-pixel-ratio.ts';
import type { MaxPixelRatioHandle } from './max-pixel-ratio.ts';
import { configurePhysicsSystem, ensureAmmoLoaded } from './physics.ts';
import type { PhysicsConfig } from './physics.ts';
import { buildAppOptions } from './presets.ts';
import type { Preset } from './types.ts';

export type InputDeviceConfig =
    | boolean
    | {
          mouse?: boolean;
          touch?: boolean;
          keyboard?: boolean;
          elementInput?: boolean;
      };

export interface CanvasAppConfig {
    presets: Preset | readonly Preset[];
    deviceTypes?: string[];
    graphicsDeviceOptions?: Record<string, unknown>;
    physics?: PhysicsConfig;
    input?: InputDeviceConfig;
    maxPixelRatio?: number;
    /** Whether CanvasLifecycleQueue attaches its own maxPixelRatio listener (default `true`; `<AppBase>` passes `false` and owns its own reactive handle). */
    manageMaxPixelRatio?: boolean;
    holdClockUntilReady?: boolean;
    createDevice?: (canvas: HTMLCanvasElement, options: Record<string, unknown>) => Promise<GraphicsDevice>;
    onAppCreated?: (app: AppBase) => void;
    beforeAppDestroy?: (app: AppBase) => void;
}

export interface CanvasLease {
    readonly key: string;
    readonly ready: Promise<AppBase>;
    release: () => void;
}

interface ResolvedInputConfig {
    mouse: boolean;
    touch: boolean;
    keyboard: boolean;
    elementInput: boolean;
}

interface ActiveEntry {
    readonly key: string;
    readonly ready: Promise<AppBase>;
    app: AppBase | null;
    dprHandle: MaxPixelRatioHandle | null;
    refCount: number;
    disposeScheduled: boolean;
    disposed: boolean;
    beforeAppDestroy?: (app: AppBase) => void;
}

interface CanvasSlot {
    chain: Promise<void>;
    pending: number;
    active: ActiveEntry | null;
}

const DEFAULT_DEVICE_TYPES: readonly string[] = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const canvasSlots = new WeakMap<HTMLCanvasElement, CanvasSlot>();
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

function getObjectId(obj: object): number {
    let id = objectIds.get(obj);
    if (id === undefined) {
        id = nextObjectId++;
        objectIds.set(obj, id);
    }
    return id;
}

function getSlot(canvas: HTMLCanvasElement): CanvasSlot {
    let slot = canvasSlots.get(canvas);
    if (!slot) {
        slot = {
            chain: Promise.resolve(),
            pending: 0,
            active: null
        };
        canvasSlots.set(canvas, slot);
    }
    return slot;
}

function resolveInputConfig(input?: InputDeviceConfig): ResolvedInputConfig {
    if (input === false) {
        return { mouse: false, touch: false, keyboard: false, elementInput: false };
    }
    if (input === true || input === undefined) {
        return { mouse: true, touch: true, keyboard: true, elementInput: true };
    }
    return {
        mouse: input.mouse ?? true,
        touch: input.touch ?? true,
        keyboard: input.keyboard ?? true,
        elementInput: input.elementInput ?? true
    };
}

function canonicalizeValue(value: unknown, seen: WeakSet<object>): unknown {
    if (value === null || value === undefined) {
        return null;
    }
    const t = typeof value;
    if (t === 'boolean' || t === 'number' || t === 'string') {
        return value;
    }
    if (t === 'function' || t === 'symbol') {
        return typeof value === 'function' ? `__fn:${getObjectId(value)}` : String(value);
    }
    if (value instanceof Vec3) {
        return [value.x, value.y, value.z];
    }
    if (Array.isArray(value)) {
        return value.map((item) => canonicalizeValue(item, seen));
    }
    if (t === 'object') {
        const obj = value as Record<string, unknown>;
        if (seen.has(obj)) {
            return `__ref:${getObjectId(obj)}`;
        }
        const proto = Object.getPrototypeOf(obj);
        if (proto !== null && proto !== Object.prototype) {
            return `__obj:${getObjectId(obj)}`;
        }
        seen.add(obj);
        const sorted: Record<string, unknown> = {};
        const keys = Object.keys(obj).sort();
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (obj[k] !== undefined) {
                sorted[k] = canonicalizeValue(obj[k], seen);
            }
        }
        seen.delete(obj);
        return sorted;
    }
    return String(value);
}

function serializePreset(preset: Preset): unknown {
    return {
        name: preset.name ?? null,
        systems: preset.componentSystems ? preset.componentSystems.map((s) => getObjectId(s)) : [],
        handlers: preset.resourceHandlers ? preset.resourceHandlers.map((h) => getObjectId(h)) : [],
        sound: Boolean(preset.needsSoundManager),
        elementInput: Boolean(preset.needsElementInput),
        configure: preset.configure ? getObjectId(preset.configure) : null
    };
}

function serializePhysicsConfig(physics?: PhysicsConfig): unknown {
    if (!physics) {
        return false;
    }
    if (physics === true) {
        return true;
    }
    return {
        glueUrl: physics.glueUrl ?? null,
        wasmUrl: physics.wasmUrl ?? null,
        fallbackUrl: physics.fallbackUrl ?? null,
        ammo:
            physics.ammo !== undefined &&
            physics.ammo !== null &&
            (typeof physics.ammo === 'object' || typeof physics.ammo === 'function')
                ? `__ammo:${getObjectId(physics.ammo as object)}`
                : (physics.ammo ?? null),
        gravity:
            physics.gravity instanceof Vec3
                ? [physics.gravity.x, physics.gravity.y, physics.gravity.z]
                : physics.gravity
                  ? Array.from(physics.gravity)
                  : null,
        fixedTimeStep: physics.fixedTimeStep ?? null,
        maxSubSteps: physics.maxSubSteps ?? null
    };
}

/**
 * Computes a deterministic structural key for a `CanvasAppConfig`.
 * Changes to `presets`, `deviceTypes`, `graphicsDeviceOptions`, `physics`, or `input`
 * produce a distinct key and trigger sequential teardown + re-initialization.
 */
export function computeCanvasConfigKey(config: CanvasAppConfig): string {
    const presetList = Array.isArray(config.presets) ? config.presets : [config.presets];
    const deviceTypes = config.deviceTypes ? [...config.deviceTypes] : DEFAULT_DEVICE_TYPES;
    const seen = new WeakSet<object>();

    return JSON.stringify({
        presets: presetList.map(serializePreset),
        deviceTypes,
        graphicsDeviceOptions: config.graphicsDeviceOptions
            ? canonicalizeValue(config.graphicsDeviceOptions, seen)
            : null,
        physics: serializePhysicsConfig(config.physics),
        input: resolveInputConfig(config.input)
    });
}

function enqueueOnSlot<T>(slot: CanvasSlot, task: () => Promise<T> | T): Promise<T> {
    if (slot.pending === 0) {
        slot.pending = 1;
        let result: Promise<T>;
        try {
            result = Promise.resolve(task());
        } catch (err) {
            result = Promise.reject(err);
        }
        slot.chain = result.then(
            () => {
                slot.pending--;
            },
            () => {
                slot.pending--;
            }
        );
        return result;
    }

    slot.pending++;
    const result = slot.chain.then(() => task());
    slot.chain = result.then(
        () => {
            slot.pending--;
        },
        () => {
            slot.pending--;
        }
    );
    return result;
}

function detachInputOverrides(overrides: Partial<AppOptions>): void {
    overrides.mouse?.off();
    overrides.mouse?.detach();
    overrides.keyboard?.off();
    overrides.keyboard?.detach();
    overrides.touch?.off();
    overrides.touch?.detach();
    overrides.elementInput?.detach();
}

function destroyEntry(entry: ActiveEntry): void {
    const app = entry.app;
    entry.app = null;

    if (entry.dprHandle) {
        entry.dprHandle.dispose();
        entry.dprHandle = null;
    }

    if (!app) {
        return;
    }

    try {
        entry.beforeAppDestroy?.(app);
    } finally {
        app.destroy();
    }
}

function scheduleTeardown(slot: CanvasSlot, entry: ActiveEntry): void {
    if (entry.disposed) {
        return;
    }
    entry.disposed = true;
    entry.disposeScheduled = false;
    if (slot.active === entry) {
        slot.active = null;
    }
    enqueueOnSlot(slot, () => destroyEntry(entry));
}

async function bootCanvasApp(canvas: HTMLCanvasElement, config: CanvasAppConfig, entry: ActiveEntry): Promise<AppBase> {
    // WORKAROUND(playcanvas): `createGraphicsDevice` mutates `options.deviceTypes` in place
    // (pushing DEVICETYPE_WEBGL2 when absent). Always pass a fresh shallow copy.
    const deviceTypes = config.deviceTypes ? [...config.deviceTypes] : [...DEFAULT_DEVICE_TYPES];
    const deviceOptions: Record<string, unknown> = {
        ...config.graphicsDeviceOptions,
        deviceTypes
    };

    const devicePromise = config.createDevice
        ? config.createDevice(canvas, deviceOptions)
        : createGraphicsDevice(canvas, deviceOptions);

    const physicsEnabled = Boolean(config.physics);
    const ammoPromise = physicsEnabled ? ensureAmmoLoaded(config.physics) : Promise.resolve(undefined);

    const [deviceResult, ammoResult] = await Promise.allSettled([devicePromise, ammoPromise]);

    if (deviceResult.status === 'rejected') {
        throw deviceResult.reason;
    }

    const device = deviceResult.value;
    if (ammoResult.status === 'rejected') {
        device.destroy();
        throw ammoResult.reason;
    }

    const inputCfg = resolveInputConfig(config.input);
    const isBrowser =
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof canvas.addEventListener === 'function';

    const overrides: Partial<AppOptions> = {};
    if (isBrowser) {
        if (inputCfg.mouse) {
            overrides.mouse = new Mouse(canvas);
        }
        if (inputCfg.touch) {
            overrides.touch = new TouchDevice(canvas);
        }
        if (inputCfg.keyboard) {
            overrides.keyboard = new Keyboard(window);
        }
        if (inputCfg.elementInput) {
            overrides.elementInput = new ElementInput(canvas);
        }
    }

    let app: AppBase | null = null;
    try {
        // Omit graphicsDevice from overrides when calling buildAppOptions so presets with
        // `needsElementInput` never auto-construct ElementInput when `input.elementInput === false`.
        const appOptions = buildAppOptions(config.presets, overrides, inputCfg.elementInput ? canvas : null);
        appOptions.graphicsDevice = device;

        app = new AppBase(canvas);
        app.init(appOptions);
        if (typeof app.setCanvasResolution === 'function') {
            app.setCanvasResolution(RESOLUTION_AUTO);
        }

        const presetList = Array.isArray(config.presets) ? config.presets : [config.presets];
        for (let i = 0; i < presetList.length; i++) {
            presetList[i]?.configure?.(appOptions, app);
        }

        if (physicsEnabled) {
            configurePhysicsSystem(app, config.physics);
        }

        if (config.holdClockUntilReady) {
            app.timeScale = 0;
            const soundManager = (app.systems?.sound as { manager?: { suspend?: () => void } } | undefined)?.manager;
            if (typeof soundManager?.suspend === 'function') {
                soundManager.suspend();
            }
        }
    } catch (err) {
        if (app) {
            app.destroy();
        } else {
            detachInputOverrides(overrides);
            device.destroy();
        }
        throw err;
    }

    entry.app = app;

    if (!entry.disposed) {
        try {
            if (config.manageMaxPixelRatio !== false) {
                entry.dprHandle = attachMaxPixelRatio(app, config.maxPixelRatio);
            }
            config.onAppCreated?.(app);
        } catch (err) {
            entry.app = null;
            entry.dprHandle?.dispose();
            entry.dprHandle = null;
            app.destroy();
            throw err;
        }
    }

    return app;
}

function createLease(slot: CanvasSlot, entry: ActiveEntry): CanvasLease {
    let released = false;

    return {
        key: entry.key,
        ready: entry.ready,
        release(): void {
            if (released) {
                return;
            }
            released = true;

            if (entry.disposed) {
                return;
            }

            entry.refCount = Math.max(0, entry.refCount - 1);
            if (entry.refCount === 0 && !entry.disposeScheduled) {
                entry.disposeScheduled = true;
                queueMicrotask(() => {
                    if (!entry.disposed && entry.disposeScheduled && entry.refCount === 0) {
                        scheduleTeardown(slot, entry);
                    }
                });
            }
        }
    };
}

/**
 * Acquires a ref-counted, StrictMode-safe PlayCanvas `AppBase` lease for `canvas`.
 *
 * - Same canvas + same config key during synchronous StrictMode remount adopts the
 *   exact in-flight `AppBase` promise and cancels pending microtask teardown (1 device init, 0 unconfigure).
 * - Real unmount awaits any in-flight init, invokes `beforeAppDestroy(app)`, then calls `app.destroy()`.
 * - Config changes chain `destroy(prev)` followed strictly by `init(next)` on a per-canvas FIFO queue.
 */
export function acquireCanvasApp(canvas: HTMLCanvasElement, config: CanvasAppConfig): CanvasLease {
    const slot = getSlot(canvas);
    const key = computeCanvasConfigKey(config);

    // Same canvas + same config key: adopt existing (or in-flight) entry and cancel pending teardown.
    if (slot.active !== null && slot.active.key === key && !slot.active.disposed) {
        const active = slot.active;
        active.refCount++;
        active.disposeScheduled = false;
        active.beforeAppDestroy = config.beforeAppDestroy;
        if (active.dprHandle) {
            active.dprHandle.update(config.maxPixelRatio);
        }
        return createLease(slot, active);
    }

    // Different config key on the same canvas: schedule teardown of previous entry strictly before new init.
    if (slot.active !== null) {
        scheduleTeardown(slot, slot.active);
    }

    let resolveReady!: (app: AppBase) => void;
    let rejectReady!: (err: unknown) => void;
    const ready = new Promise<AppBase>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
    });

    const entry: ActiveEntry = {
        key,
        ready,
        app: null,
        dprHandle: null,
        refCount: 1,
        disposeScheduled: false,
        disposed: false,
        beforeAppDestroy: config.beforeAppDestroy
    };

    slot.active = entry;

    enqueueOnSlot(slot, async () => {
        // Superseded before initialization even began — skip device creation without unhandled rejection.
        if (entry.disposed) {
            return;
        }
        try {
            const app = await bootCanvasApp(canvas, config, entry);
            resolveReady(app);
        } catch (err) {
            if (slot.active === entry) {
                slot.active = null;
            }
            entry.disposed = true;
            rejectReady(err);
        }
    });

    return createLease(slot, entry);
}
