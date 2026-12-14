import { Entity, Picker, Vec3 } from 'playcanvas';
import type { AppBase, CameraComponent, GSplatComponent, GraphNode, MeshInstance, RaycastResult } from 'playcanvas';
import { ContinuousEventPriority, DiscreteEventPriority } from 'react-reconciler/constants.js';

import { HOST_ENTITY, POINTER_EVENTS, POINTER_EVENT_KEYS } from '../reconciler/host-types.ts';
import type { EntityNode, HostNode, PointerEventKey, PointerRegistryLike } from '../reconciler/host-types.ts';
import { runWithPriority } from '../reconciler/reconciler.ts';
import type { PlayCanvasPointerEventLike } from '../types/events.ts';

import { getDeviceTracker } from './device-tracker.ts';

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export interface DomPointerEventLike {
    readonly type?: string;
    readonly target?: unknown;
    readonly clientX?: number;
    readonly clientY?: number;
    readonly offsetX?: number;
    readonly offsetY?: number;
    readonly button?: number;
    readonly buttons?: number;
    readonly pointerId?: number;
    readonly pointerType?: string;
    readonly altKey?: boolean;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly shiftKey?: boolean;
    readonly deltaX?: number;
    readonly deltaY?: number;
    readonly deltaZ?: number;
    readonly detail?: number;
    preventDefault?: () => void;
    stopPropagation?: () => void;
}

export type DomPointerEventType =
    'pointermove' | 'pointerdown' | 'pointerup' | 'pointercancel' | 'pointerleave' | 'dblclick' | 'wheel';

export interface PickHit {
    readonly entity: Entity;
    readonly hit?: unknown;
    readonly point?: Vec3;
    readonly normal?: Vec3;
    readonly distance?: number;
}

export interface PickingBackend {
    pick(
        x: number,
        y: number,
        canvasWidth: number,
        canvasHeight: number,
        app: AppBase
    ): Promise<PickHit | null> | PickHit | null;
    dispose?: () => void;
}

export interface GpuPickerOptions {
    /** Pick buffer scale factor relative to canvas CSS size. Defaults to `1`. */
    scale?: number;
}

export interface PhysicsRaycastPickerOptions {
    filterCollisionGroup?: number;
    filterCollisionMask?: number;
    hitBackFaces?: boolean;
    filterTags?: unknown[];
    filterCallback?: (entity: Entity) => boolean;
}

export type MockPickerResolver = (
    x: number,
    y: number,
    canvasWidth: number,
    canvasHeight: number,
    app: AppBase
) => Promise<PickHit | null> | PickHit | null;

export interface MockPickingBackend extends PickingBackend {
    setNextHit: (hit: PickHit | null) => void;
    setResolver: (resolver: MockPickerResolver | null) => void;
    readonly pickCount: number;
    resetPickCount: () => void;
}

export interface PointerManagerOptions {
    backend?: PickingBackend;
    clickDistance?: number;
    pickOnFrame?: boolean;
}

// ---------------------------------------------------------------------------
// Internal Constants & Helpers
// ---------------------------------------------------------------------------

const DEFAULT_POINTER_ID = 0;
const DEFAULT_CLICK_DISTANCE = 6;
const DBLCLICK_PAIR_WINDOW_MS = 600;
const DRAG_DBLCLICK_SUPPRESS_MS = 50;

const PASSIVE_LISTENER_OPTIONS: AddEventListenerOptions = { passive: true };

type Demand = { hover: number; press: number; wheel: number };

const needsPress = (demand: Demand) => demand.press > 0;
const canvasListenerRules = {
    pointermove: (demand, captured) => demand.hover > 0 || captured,
    pointerleave: (demand) => demand.hover > 0,
    pointerdown: needsPress,
    pointerup: needsPress,
    dblclick: needsPress,
    pointercancel: (demand, captured) => demand.press > 0 || demand.hover > 0 || captured,
    wheel: (demand) => demand.wheel > 0
} satisfies Record<DomPointerEventType, (demand: Demand, captured: boolean) => boolean>;
const canvasEventTypes = Object.keys(canvasListenerRules) as DomPointerEventType[];

function getNow(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function isPromiseLike<T>(value: T | PromiseLike<T>): value is PromiseLike<T> {
    return (
        value !== null &&
        (typeof value === 'object' || typeof value === 'function') &&
        typeof (value as PromiseLike<T>).then === 'function'
    );
}

// Keep synchronous picks in the current event, without a microtask or promise wrapper.
function finishPick(
    result: ReturnType<PickingBackend['pick']>,
    finish: (hit: PickHit | null) => void
): Promise<void> | null {
    if (isPromiseLike(result)) {
        return Promise.resolve(result).then(finish);
    }
    finish(result);
    return null;
}

function snapshotDomEvent(event: DomPointerEventLike): DomPointerEventLike {
    return {
        type: event.type,
        clientX: event.clientX,
        clientY: event.clientY,
        offsetX: event.offsetX,
        offsetY: event.offsetY,
        button: event.button,
        buttons: event.buttons,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        detail: event.detail
    };
}

// ---------------------------------------------------------------------------
// PlayCanvasPointerEvent
// ---------------------------------------------------------------------------

interface PointerCaptureBridge {
    capture: (pointerId: number, hostNode: EntityNode) => void;
    release: (pointerId: number, hostNode: EntityNode) => void;
}

export class PlayCanvasPointerEvent implements PlayCanvasPointerEventLike {
    readonly type: string;
    readonly entity: Entity;
    readonly target: Entity;
    readonly hit?: unknown;
    readonly point?: Vec3;
    readonly normal?: Vec3;
    readonly distance?: number;
    readonly nativeEvent?: DomPointerEventLike;

    private _currentTarget: Entity;
    private _currentHostNode: EntityNode | null;
    private readonly _captureBridge: PointerCaptureBridge | null;
    private _propagationStopped = false;
    private _immediatePropagationStopped = false;

    constructor(init: {
        type: string;
        target: Entity;
        currentTarget?: Entity;
        currentHostNode?: EntityNode | null;
        hit?: PickHit | null;
        nativeEvent?: DomPointerEventLike;
        captureBridge?: PointerCaptureBridge | null;
    }) {
        this.type = init.type;
        this.entity = init.target;
        this.target = init.target;
        this._currentTarget = init.currentTarget ?? init.target;
        this._currentHostNode = init.currentHostNode ?? null;
        this._captureBridge = init.captureBridge ?? null;
        this.nativeEvent = init.nativeEvent;

        if (init.hit) {
            this.hit = init.hit.hit;
            this.point = init.hit.point;
            this.normal = init.hit.normal;
            this.distance = init.hit.distance;
        }
    }

    get currentTarget(): Entity {
        return this._currentTarget;
    }

    get clientX(): number | undefined {
        return this.nativeEvent?.clientX;
    }

    get clientY(): number | undefined {
        return this.nativeEvent?.clientY;
    }

    get button(): number | undefined {
        return this.nativeEvent?.button;
    }

    get buttons(): number | undefined {
        return this.nativeEvent?.buttons;
    }

    get pointerId(): number | undefined {
        return this.nativeEvent?.pointerId;
    }

    get pointerType(): string | undefined {
        return this.nativeEvent?.pointerType;
    }

    get altKey(): boolean | undefined {
        return this.nativeEvent?.altKey;
    }

    get ctrlKey(): boolean | undefined {
        return this.nativeEvent?.ctrlKey;
    }

    get metaKey(): boolean | undefined {
        return this.nativeEvent?.metaKey;
    }

    get shiftKey(): boolean | undefined {
        return this.nativeEvent?.shiftKey;
    }

    get deltaX(): number | undefined {
        return this.nativeEvent?.deltaX;
    }

    get deltaY(): number | undefined {
        return this.nativeEvent?.deltaY;
    }

    get deltaZ(): number | undefined {
        return this.nativeEvent?.deltaZ;
    }

    get isPropagationStopped(): boolean {
        return this._propagationStopped;
    }

    get isImmediatePropagationStopped(): boolean {
        return this._immediatePropagationStopped;
    }

    stopPropagation = (): void => {
        this._propagationStopped = true;
    };

    stopImmediatePropagation = (): void => {
        this._propagationStopped = true;
        this._immediatePropagationStopped = true;
    };

    setPointerCapture = (pointerId?: number): void => {
        if (!this._captureBridge || !this._currentHostNode) {
            return;
        }
        const id = pointerId ?? this.pointerId ?? DEFAULT_POINTER_ID;
        this._captureBridge.capture(id, this._currentHostNode);
    };

    releasePointerCapture = (pointerId?: number): void => {
        if (!this._captureBridge || !this._currentHostNode) {
            return;
        }
        const id = pointerId ?? this.pointerId ?? DEFAULT_POINTER_ID;
        this._captureBridge.release(id, this._currentHostNode);
    };

    /** @internal */
    _setCurrentTarget(entity: Entity, hostNode: EntityNode): void {
        this._currentTarget = entity;
        this._currentHostNode = hostNode;
    }
}

// ---------------------------------------------------------------------------
// Camera & Hit Resolution Helpers
// ---------------------------------------------------------------------------

function isPointInCameraRect(
    camera: CameraComponent,
    x: number,
    y: number,
    canvasWidth: number,
    canvasHeight: number
): boolean {
    if (canvasWidth <= 0 || canvasHeight <= 0) {
        return false;
    }
    const rect = camera.rect;
    if (!rect || rect.z <= 0 || rect.w <= 0) {
        return false;
    }
    const nx = x / canvasWidth;
    const nyBottomLeft = 1 - y / canvasHeight;
    return nx >= rect.x && nx <= rect.x + rect.z && nyBottomLeft >= rect.y && nyBottomLeft <= rect.y + rect.w;
}

function getOrderedActiveCameras(app: AppBase): CameraComponent[] {
    const cameras = app.systems?.camera?.cameras;
    if (!cameras || cameras.length === 0) {
        return [];
    }

    // PlayCanvas stores `cameras` sorted ascending by priority.
    // Iterate in reverse and stably sort descending by priority so the topmost camera is always tested first.
    const indexed: { camera: CameraComponent; index: number }[] = [];
    for (let i = cameras.length - 1; i >= 0; i--) {
        const camera = cameras[i];
        if (!camera || !camera.enabled || !camera.entity?.enabled || camera.renderTarget != null) {
            continue;
        }
        indexed.push({ camera, index: i });
    }

    indexed.sort((a, b) => {
        const diff = b.camera.priority - a.camera.priority;
        return diff !== 0 ? diff : b.index - a.index;
    });

    const ordered: CameraComponent[] = [];
    for (let i = 0; i < indexed.length; i++) {
        ordered.push(indexed[i].camera);
    }
    return ordered;
}

function hasGsplatEntities(app: AppBase): boolean {
    const gsplatSystem = app.systems?.gsplat as { store?: Record<string, unknown> } | undefined;
    if (gsplatSystem?.store) {
        for (const _key in gsplatSystem.store) {
            return true;
        }
    }

    const layerList = app.scene?.layers?.layerList;
    if (layerList) {
        for (let i = 0; i < layerList.length; i++) {
            const placements = (layerList[i] as { gsplatPlacements?: unknown[] }).gsplatPlacements;
            if (placements && placements.length > 0) {
                return true;
            }
        }
    }

    return false;
}

function ensureGsplatPickIds(app: AppBase): void {
    const gsplatParams = app.scene?.gsplat as { enableIds?: boolean } | null | undefined;
    if (gsplatParams && !gsplatParams.enableIds && hasGsplatEntities(app)) {
        gsplatParams.enableIds = true;
    }
}

function resolveEntityFromGpuHit(hit: MeshInstance | GSplatComponent | unknown): Entity | null {
    if (!hit || typeof hit !== 'object') {
        return null;
    }

    if (hit instanceof Entity) {
        return hit;
    }

    // Unified GSplatComponent hit (PlayCanvas 2.24+): exposes `.entity`
    const maybeComponent = hit as { entity?: unknown };
    if (maybeComponent.entity instanceof Entity) {
        return maybeComponent.entity;
    }

    // Standard MeshInstance hit: walk `.node` up through GraphNode parents to find an Entity
    const maybeMeshInstance = hit as { node?: GraphNode | null };
    let node: GraphNode | null | undefined = maybeMeshInstance.node;
    while (node) {
        if (node instanceof Entity) {
            return node;
        }
        node = node.parent;
    }

    return null;
}

function isOccludedByElementInput(app: AppBase): boolean {
    const elementInput = app.elementInput as
        | {
              enabled?: boolean;
              hoveredElement?: unknown;
              _hoveredElement?: unknown;
          }
        | null
        | undefined;
    if (!elementInput || elementInput.enabled === false) {
        return false;
    }

    // WORKAROUND(playcanvas): ElementInput only stores `_hoveredElement` (no public `hoveredElement` getter) in 2.24.4.
    const hovered = elementInput.hoveredElement ?? elementInput._hoveredElement;
    return hovered != null;
}

// ---------------------------------------------------------------------------
// Built-in Picking Backends
// ---------------------------------------------------------------------------

/**
 * GPU pick-buffer backend powered by PlayCanvas `Picker` and WebGPU-safe `getSelectionAsync`.
 * Allocates zero GPU resources until the first `pick()` call against a covering camera.
 */
export function createGpuPicker(options?: GpuPickerOptions): PickingBackend {
    const rawScale = options?.scale ?? 1;
    const scale = typeof rawScale === 'number' && Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;

    let picker: Picker | null = null;
    let pickerApp: AppBase | null = null;
    let untrackDevice: (() => void) | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let disposed = false;

    const cleanupPicker = (): void => {
        if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver = null;
        }
        if (untrackDevice) {
            untrackDevice();
            untrackDevice = null;
        }
        if (picker) {
            picker.destroy();
            picker = null;
        }
        pickerApp = null;
    };

    const ensurePicker = (app: AppBase, width: number, height: number): Picker => {
        if (picker && pickerApp !== app) {
            cleanupPicker();
        }

        if (!picker) {
            picker = new Picker(app, width, height);
            pickerApp = app;
            untrackDevice = getDeviceTracker(app).track(picker);

            const canvas = app.graphicsDevice?.canvas;
            if (typeof ResizeObserver !== 'undefined' && typeof Element !== 'undefined' && canvas instanceof Element) {
                resizeObserver = new ResizeObserver((entries) => {
                    if (disposed || !picker) {
                        return;
                    }
                    const entry = entries[entries.length - 1];
                    const rect = entry?.contentRect;
                    if (!rect || rect.width <= 0 || rect.height <= 0) {
                        return;
                    }
                    const nextW = Math.max(1, Math.floor(rect.width * scale));
                    const nextH = Math.max(1, Math.floor(rect.height * scale));
                    if (picker.width !== nextW || picker.height !== nextH) {
                        picker.resize(nextW, nextH);
                    }
                });
                resizeObserver.observe(canvas);
            }
        } else if (picker.width !== width || picker.height !== height) {
            picker.resize(width, height);
        }

        return picker;
    };

    return {
        async pick(
            x: number,
            y: number,
            canvasWidth: number,
            canvasHeight: number,
            app: AppBase
        ): Promise<PickHit | null> {
            if (disposed || canvasWidth <= 0 || canvasHeight <= 0) {
                return null;
            }

            const cameras = getOrderedActiveCameras(app);
            if (cameras.length === 0) {
                return null;
            }

            // Collect covering cameras before allocating any GPU pick buffer.
            const covering: CameraComponent[] = [];
            for (let i = 0; i < cameras.length; i++) {
                const camera = cameras[i];
                if (!isPointInCameraRect(camera, x, y, canvasWidth, canvasHeight)) {
                    continue;
                }
                covering.push(camera);
                if (camera.clearColorBuffer === true) {
                    break;
                }
            }

            if (covering.length === 0) {
                return null;
            }

            ensureGsplatPickIds(app);

            const targetWidth = Math.max(1, Math.floor(canvasWidth * scale));
            const targetHeight = Math.max(1, Math.floor(canvasHeight * scale));
            const activePicker = ensurePicker(app, targetWidth, targetHeight);

            for (let i = 0; i < covering.length; i++) {
                if (disposed) {
                    return null;
                }

                const camera = covering[i];
                activePicker.prepare(camera, app.scene);

                const pickX = (x / canvasWidth) * activePicker.width;
                const pickY = (y / canvasHeight) * activePicker.height;
                const selection = await activePicker.getSelectionAsync(pickX, pickY);

                if (disposed) {
                    return null;
                }

                for (let j = 0; j < selection.length; j++) {
                    const item = selection[j];
                    const entity = resolveEntityFromGpuHit(item);
                    if (entity) {
                        return { entity, hit: item };
                    }
                }
            }

            return null;
        },

        dispose(): void {
            if (disposed) {
                return;
            }
            disposed = true;
            cleanupPicker();
        }
    };
}

/**
 * Physics raycast backend casting rays through active cameras against `app.systems.rigidbody.raycastFirst`.
 */
export function createPhysicsRaycastPicker(options?: PhysicsRaycastPickerOptions): PickingBackend {
    // Scratch vectors allocated lazily on first pick (zero PlayCanvas constructors at import time).
    let fromVec: Vec3 | null = null;
    let toVec: Vec3 | null = null;

    return {
        pick(x: number, y: number, canvasWidth: number, canvasHeight: number, app: AppBase): PickHit | null {
            if (canvasWidth <= 0 || canvasHeight <= 0) {
                return null;
            }

            const rigidbody = app.systems?.rigidbody;
            if (!rigidbody || typeof rigidbody.raycastFirst !== 'function') {
                return null;
            }

            const cameras = getOrderedActiveCameras(app);
            if (cameras.length === 0) {
                return null;
            }

            if (!fromVec) {
                fromVec = new Vec3();
                toVec = new Vec3();
            }
            const from = fromVec;
            const to = toVec!;

            for (let i = 0; i < cameras.length; i++) {
                const camera = cameras[i];
                if (!isPointInCameraRect(camera, x, y, canvasWidth, canvasHeight)) {
                    continue;
                }

                camera.screenToWorld(x, y, camera.nearClip, from, canvasWidth, canvasHeight);
                camera.screenToWorld(x, y, camera.farClip, to, canvasWidth, canvasHeight);

                const result: RaycastResult | null = rigidbody.raycastFirst(from, to, options);
                if (result && result.entity) {
                    const point = result.point ? result.point.clone() : undefined;
                    const normal = result.normal ? result.normal.clone() : undefined;
                    const distance = point
                        ? camera.entity
                            ? camera.entity.getPosition().distance(point)
                            : from.distance(point)
                        : undefined;
                    return {
                        entity: result.entity,
                        hit: result,
                        point,
                        normal,
                        distance
                    };
                }

                if (camera.clearColorBuffer === true) {
                    break;
                }
            }

            return null;
        }
    };
}

/**
 * Composite backend that tries child backends in order and returns the first hit.
 */
export function createCompositePicker(backends: readonly PickingBackend[]): PickingBackend {
    const list = backends.slice();

    const continueAsync = async (
        firstPromise: PromiseLike<PickHit | null>,
        nextIndex: number,
        x: number,
        y: number,
        canvasWidth: number,
        canvasHeight: number,
        app: AppBase
    ): Promise<PickHit | null> => {
        const firstHit = await firstPromise;
        if (firstHit) {
            return firstHit;
        }
        for (let i = nextIndex; i < list.length; i++) {
            const hit = await list[i].pick(x, y, canvasWidth, canvasHeight, app);
            if (hit) {
                return hit;
            }
        }
        return null;
    };

    return {
        pick(
            x: number,
            y: number,
            canvasWidth: number,
            canvasHeight: number,
            app: AppBase
        ): Promise<PickHit | null> | PickHit | null {
            for (let i = 0; i < list.length; i++) {
                const result = list[i].pick(x, y, canvasWidth, canvasHeight, app);
                if (isPromiseLike(result)) {
                    return continueAsync(result, i + 1, x, y, canvasWidth, canvasHeight, app);
                }
                if (result) {
                    return result;
                }
            }
            return null;
        },

        dispose(): void {
            for (let i = 0; i < list.length; i++) {
                list[i].dispose?.();
            }
        }
    };
}

/**
 * Synchronous (or resolver-driven) mock backend for headless unit and integration tests.
 */
export function createMockPickerBackend(resolver?: MockPickerResolver): MockPickingBackend {
    let currentResolver: MockPickerResolver | null = resolver ?? null;
    let hasFixedHit = false;
    let fixedHit: PickHit | null = null;
    let count = 0;

    return {
        get pickCount(): number {
            return count;
        },

        setNextHit(hit: PickHit | null): void {
            hasFixedHit = true;
            fixedHit = hit;
        },

        setResolver(fn: MockPickerResolver | null): void {
            hasFixedHit = false;
            currentResolver = fn;
        },

        resetPickCount(): void {
            count = 0;
        },

        pick(
            x: number,
            y: number,
            canvasWidth: number,
            canvasHeight: number,
            app: AppBase
        ): Promise<PickHit | null> | PickHit | null {
            count++;
            if (hasFixedHit) {
                return fixedHit;
            }
            if (currentResolver) {
                return currentResolver(x, y, canvasWidth, canvasHeight, app);
            }
            return null;
        }
    };
}

// ---------------------------------------------------------------------------
// React Host Chain & NCA Helpers
// ---------------------------------------------------------------------------

function isHostNodeInteractive(node: EntityNode): boolean {
    return node.mounted && node.target !== null && !node.hiddenByActivity;
}

function buildReactHostChain(start: EntityNode): EntityNode[] {
    const chain: EntityNode[] = [];
    let cur: HostNode | null = start;
    while (cur !== null) {
        if (cur.kind === HOST_ENTITY && isHostNodeInteractive(cur)) {
            // Exclude synthetic container rootNode when it carries no pointer handlers.
            if (cur.parent !== null || cur.pointerHandlers !== null) {
                chain.push(cur);
            }
        }
        cur = cur.parent;
    }
    return chain;
}

function findNearestCommonAncestor(chainA: readonly EntityNode[], chainB: readonly EntityNode[]): EntityNode | null {
    if (chainA.length === 0 || chainB.length === 0) {
        return null;
    }
    const setB = new Set<EntityNode>(chainB);
    for (let i = 0; i < chainA.length; i++) {
        if (setB.has(chainA[i])) {
            return chainA[i];
        }
    }
    return null;
}

function chainsEqual(a: readonly EntityNode[], b: readonly EntityNode[]): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false;
        }
    }
    return true;
}

function filterLiveChain(chain: EntityNode[]): EntityNode[] {
    return chain.every(isHostNodeInteractive) ? chain : chain.filter(isHostNodeInteractive);
}

// ---------------------------------------------------------------------------
// PointerManager
// ---------------------------------------------------------------------------

interface ActivePressState {
    readonly button: number;
    readonly downX: number;
    readonly downY: number;
    downChain: EntityNode[];
    readonly downHit: PickHit | null;
}

interface LastClickState {
    readonly button: number;
    readonly x: number;
    readonly y: number;
    readonly chain: EntityNode[];
    readonly time: number;
}

type QueuedTaskKind = DomPointerEventType | 'frame-hover';

interface QueuedPointerTask {
    readonly kind: QueuedTaskKind;
    readonly pointerId: number;
    readonly domEvent: DomPointerEventLike;
    readonly fromCanvasDom: boolean;
    hoverEpoch: number;
    resolve: () => void;
    reject: (error: unknown) => void;
}

interface CanvasRectLike {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

interface CanvasLike extends EventTarget {
    clientWidth?: number;
    clientHeight?: number;
    width?: number;
    height?: number;
    getBoundingClientRect?: () => CanvasRectLike;
    setPointerCapture?: (pointerId: number) => void;
    releasePointerCapture?: (pointerId: number) => void;
}

export class PointerManager implements PointerRegistryLike {
    private readonly _app: AppBase;
    private readonly _canvas: CanvasLike | null;
    private _customBackend: PickingBackend | null;
    private readonly _clickDistance: number;
    private _pickOnFrame: boolean;

    private _gpuBackend: PickingBackend | null = null;
    private _disposed = false;

    private readonly _hostByEntity = new WeakMap<GraphNode, EntityNode>();
    private readonly _entityByHost = new WeakMap<EntityNode, GraphNode>();

    private readonly _demand: Demand = { hover: 0, press: 0, wheel: 0 };
    private readonly _canvasListeners = new Set<DomPointerEventType>();
    private _windowListenersAttached = false;
    private _postRenderListenerAttached = false;

    // Per-pointer W3C state
    private readonly _hoverChains = new Map<number, EntityNode[]>();
    private readonly _activePresses = new Map<number, ActivePressState>();
    private readonly _inFlightPresses = new Set<number>();
    private readonly _captures = new Map<number, EntityNode>();
    private readonly _lastPointerEvents = new Map<number, DomPointerEventLike>();
    private readonly _hoverEpochs = new Map<number, number>();
    private _lastClick: LastClickState | null = null;
    private _lastDragRejectTime = -Infinity;
    private _lastDragRejectButton = -1;

    // Serialized FIFO event dispatch queue
    private readonly _queue: QueuedPointerTask[] = [];
    private _processing = false;

    private readonly _captureBridge: PointerCaptureBridge;

    constructor(app: AppBase, canvas: EventTarget | null, options?: PointerManagerOptions) {
        this._app = app;
        this._canvas = canvas as CanvasLike | null;
        this._customBackend = options?.backend ?? null;
        this._clickDistance = options?.clickDistance ?? DEFAULT_CLICK_DISTANCE;
        this._pickOnFrame = options?.pickOnFrame ?? false;

        this._captureBridge = {
            capture: (pointerId, hostNode) => this._setPointerCapture(pointerId, hostNode),
            release: (pointerId, hostNode) => this._releasePointerCapture(pointerId, hostNode)
        };
    }

    get hoverCount(): number {
        return this._demand.hover;
    }

    get pressCount(): number {
        return this._demand.press;
    }

    get wheelCount(): number {
        return this._demand.wheel;
    }

    get hasActiveDemand(): boolean {
        return this._demand.hover + this._demand.press + this._demand.wheel > 0;
    }

    get hasBackend(): boolean {
        return this._customBackend !== null || this._gpuBackend !== null;
    }

    get hasDomListeners(): boolean {
        return this._canvasListeners.size > 0;
    }

    get pickOnFrame(): boolean {
        return this._pickOnFrame;
    }

    setPickOnFrame(enabled: boolean): void {
        if (this._disposed || this._pickOnFrame === enabled) {
            return;
        }
        this._pickOnFrame = enabled;
        this._syncPostRenderListener();
    }

    setBackend(backend: PickingBackend | undefined): void {
        if (this._disposed) {
            return;
        }
        const nextCustom = backend ?? null;
        if (nextCustom === this._customBackend) {
            return;
        }
        this._gpuBackend?.dispose?.();
        this._gpuBackend = null;
        this._customBackend = nextCustom;
        if (this.hasActiveDemand && !this._customBackend) {
            ensureGsplatPickIds(this._app);
        }
    }

    // -----------------------------------------------------------------------
    // PointerRegistryLike
    // -----------------------------------------------------------------------

    registerEntity = (node: EntityNode): void => {
        this._syncHandlers(node, node.props);
    };

    updateHandlers = (
        node: EntityNode,
        _prevProps: Record<string, unknown>,
        nextProps: Record<string, unknown>
    ): void => {
        this._syncHandlers(node, nextProps);
    };

    private _syncHandlers(node: EntityNode, props: Record<string, unknown>): void {
        if (this._disposed || !node.target) {
            return;
        }
        if (!node.pointerHandlers) {
            node.pointerHandlers = new Map();
            this._hostByEntity.set(node.target, node);
            this._entityByHost.set(node, node.target);
        }

        const handlers = node.pointerHandlers;
        let demandChanged = false;

        for (const key of POINTER_EVENT_KEYS) {
            const nextVal = props[key];
            const nextFn = typeof nextVal === 'function' ? (nextVal as (event: unknown) => void) : undefined;
            const existing = handlers.get(key);

            if (existing && nextFn) {
                existing.fn = nextFn;
            } else if (!existing && nextFn) {
                handlers.set(key, { fn: nextFn });
                this._adjustDemand(key, 1);
                demandChanged = true;
            } else if (existing && !nextFn) {
                existing.fn = undefined;
                handlers.delete(key);
                this._adjustDemand(key, -1);
                demandChanged = true;
            }
        }

        if (demandChanged) {
            if (this.hasActiveDemand && !this._customBackend) {
                ensureGsplatPickIds(this._app);
            }
            this._syncListeners();
        }
    }

    unregisterEntity = (node: EntityNode): void => {
        const entity = this._entityByHost.get(node) ?? node.target;
        if (entity && this._hostByEntity.get(entity) === node) {
            this._hostByEntity.delete(entity);
        }
        this._entityByHost.delete(node);

        const handlers = node.pointerHandlers;
        if (handlers) {
            for (const [key, slot] of handlers) {
                slot.fn = undefined;
                this._adjustDemand(key, -1);
            }
            handlers.clear();
            node.pointerHandlers = null;
        }

        this._purgeUnmountedNodeState(node);

        if (!this._disposed) {
            this._syncListeners();
        }
    };

    // -----------------------------------------------------------------------
    // Programmatic & DOM Entry Point
    // -----------------------------------------------------------------------

    handleDomEvent = (type: DomPointerEventType | string, domEvent?: DomPointerEventLike): Promise<void> => {
        if (this._disposed || !Object.hasOwn(canvasListenerRules, type)) {
            return Promise.resolve();
        }
        return this._enqueueEvent(type as DomPointerEventType, domEvent ?? {}, false);
    };

    dispose = (): void => {
        if (this._disposed) {
            return;
        }
        this._disposed = true;
        this._syncListeners();

        // Drain any queued promises cleanly without dispatching stale events.
        while (this._queue.length > 0) {
            const task = this._queue.shift()!;
            task.resolve();
        }

        this._hoverChains.clear();
        this._activePresses.clear();
        this._inFlightPresses.clear();
        this._captures.clear();
        this._lastPointerEvents.clear();
        this._hoverEpochs.clear();
        this._lastClick = null;

        this._gpuBackend?.dispose?.();
        this._customBackend?.dispose?.();
        this._gpuBackend = null;
        this._customBackend = null;
    };

    private _adjustDemand(key: string, delta: 1 | -1): void {
        const category = POINTER_EVENTS[key as PointerEventKey]?.demand;
        if (category) {
            this._demand[category] = Math.max(0, this._demand[category] + delta);
        }
    }

    private _syncListeners(): void {
        this._syncWindowListeners();
        this._syncPostRenderListener();

        const canvas = this._canvas;
        if (!canvas || !canvas.addEventListener || !canvas.removeEventListener) {
            return;
        }
        const captured = this._captures.size > 0;
        for (const type of canvasEventTypes) {
            const needed = !this._disposed && canvasListenerRules[type](this._demand, captured);
            if (needed === this._canvasListeners.has(type)) {
                continue;
            }
            if (needed) {
                canvas.addEventListener(type, this._onCanvasEvent, PASSIVE_LISTENER_OPTIONS);
                this._canvasListeners.add(type);
            } else {
                canvas.removeEventListener(type, this._onCanvasEvent);
                this._canvasListeners.delete(type);
            }
        }
    }

    // A press can still be queued behind an unrelated pick, even for a pointer already being released.
    private _hasPendingPress(pointerId?: number): boolean {
        if (pointerId === undefined ? this._inFlightPresses.size > 0 : this._inFlightPresses.has(pointerId)) {
            return true;
        }
        return this._queue.some(
            (task) => task.kind === 'pointerdown' && (pointerId === undefined || task.pointerId === pointerId)
        );
    }

    private _syncWindowListeners(): void {
        const needed =
            !this._disposed && (this._activePresses.size > 0 || this._captures.size > 0 || this._hasPendingPress());
        if (
            needed === this._windowListenersAttached ||
            typeof window === 'undefined' ||
            !window.addEventListener ||
            !window.removeEventListener
        ) {
            return;
        }
        if (needed) {
            window.addEventListener('pointerup', this._onWindowRelease, PASSIVE_LISTENER_OPTIONS);
            window.addEventListener('pointercancel', this._onWindowRelease, PASSIVE_LISTENER_OPTIONS);
        } else {
            window.removeEventListener('pointerup', this._onWindowRelease);
            window.removeEventListener('pointercancel', this._onWindowRelease);
        }
        this._windowListenersAttached = needed;
    }

    private _syncPostRenderListener(): void {
        const needed = !this._disposed && this._pickOnFrame && this._demand.hover > 0;
        if (needed === this._postRenderListenerAttached || !this._app.on || !this._app.off) {
            return;
        }
        if (needed) {
            this._app.on('postrender', this._onPostRender);
        } else {
            this._app.off('postrender', this._onPostRender);
        }
        this._postRenderListenerAttached = needed;
    }

    private _purgeUnmountedNodeState(node: EntityNode): void {
        for (const [pointerId, captured] of Array.from(this._captures)) {
            if (captured === node) {
                this._clearCapture(pointerId);
            }
        }

        for (const [pointerId, chain] of this._hoverChains) {
            if (chain.indexOf(node) !== -1) {
                const next = chain.filter((item) => item !== node);
                if (next.length > 0) {
                    this._hoverChains.set(pointerId, next);
                } else {
                    this._hoverChains.delete(pointerId);
                }
            }
        }

        for (const press of this._activePresses.values()) {
            if (press.downChain.indexOf(node) !== -1) {
                press.downChain = press.downChain.filter((item) => item !== node);
            }
        }
    }

    // -----------------------------------------------------------------------
    // DOM Event Handlers
    // -----------------------------------------------------------------------

    private readonly _onCanvasEvent = (event: Event): void => {
        this._dispatchDomEvent(event.type as DomPointerEventType, event, true);
    };

    private _dispatchDomEvent(kind: QueuedTaskKind, domEvent: DomPointerEventLike, fromCanvasDom: boolean): void {
        this._enqueueEvent(kind, domEvent, fromCanvasDom).catch((err: unknown) => {
            if (typeof reportError === 'function') {
                reportError(err);
            } else {
                console.error(err);
            }
        });
    }

    private readonly _onWindowRelease = (event: Event): void => {
        if (this._disposed || event.target === this._canvas) {
            return;
        }
        const pointerId = (event as PointerEvent).pointerId ?? DEFAULT_POINTER_ID;
        if (
            this._captures.has(pointerId) ||
            this._hasPendingPress(pointerId) ||
            (event.type === 'pointercancel' && this._activePresses.has(pointerId))
        ) {
            // Queue the release behind any pending pick, which may establish capture.
            this._dispatchDomEvent(event.type as DomPointerEventType, event, true);
        } else if (this._activePresses.delete(pointerId)) {
            // An uncaptured release outside the canvas abandons the click.
            this._syncWindowListeners();
        }
    };

    private readonly _onPostRender = (): void => {
        if (
            this._disposed ||
            !this._pickOnFrame ||
            this._demand.hover === 0 ||
            this._processing ||
            this._lastPointerEvents.size === 0
        ) {
            return;
        }

        for (const [pointerId, lastEvent] of this._lastPointerEvents) {
            if (this._captures.has(pointerId)) {
                continue;
            }
            this._dispatchDomEvent('frame-hover', lastEvent, false);
        }
    };

    // -----------------------------------------------------------------------
    // Queueing, Coalescing & Superseding
    // -----------------------------------------------------------------------

    private _bumpHoverEpoch(pointerId: number): number {
        const next = (this._hoverEpochs.get(pointerId) ?? 0) + 1;
        this._hoverEpochs.set(pointerId, next);
        return next;
    }

    private _enqueueEvent(kind: QueuedTaskKind, domEvent: DomPointerEventLike, fromCanvasDom: boolean): Promise<void> {
        if (this._disposed) {
            return Promise.resolve();
        }

        const pointerId = domEvent.pointerId ?? DEFAULT_POINTER_ID;

        if (kind === 'pointermove' && this._demand.hover === 0 && !this._captures.has(pointerId)) {
            return Promise.resolve();
        }
        if (kind === 'frame-hover' && (this._demand.hover === 0 || this._captures.has(pointerId))) {
            return Promise.resolve();
        }
        if (kind === 'wheel' && this._demand.wheel === 0) {
            return Promise.resolve();
        }
        if ((kind === 'dblclick' || kind === 'pointerdown') && this._demand.press === 0) {
            return Promise.resolve();
        }
        if (
            kind === 'pointerup' &&
            this._demand.press === 0 &&
            !this._activePresses.has(pointerId) &&
            !this._captures.has(pointerId) &&
            !this._hasPendingPress(pointerId)
        ) {
            return Promise.resolve();
        }

        const isHoverTask = kind === 'pointermove' || kind === 'frame-hover';
        let hoverEpoch = this._hoverEpochs.get(pointerId) ?? 0;

        if (isHoverTask && !this._captures.has(pointerId)) {
            // Supersede any in-flight hover pick for this pointerId.
            hoverEpoch = this._bumpHoverEpoch(pointerId);

            // Coalesce with a trailing queued hover task for the same pointerId when no discrete event sits between.
            const tail = this._queue.length > 0 ? this._queue[this._queue.length - 1] : null;
            if (tail && tail.pointerId === pointerId && (tail.kind === 'pointermove' || tail.kind === 'frame-hover')) {
                const supersededResolve = tail.resolve;
                return new Promise<void>((resolve, reject) => {
                    this._queue[this._queue.length - 1] = {
                        kind: tail.kind === 'pointermove' ? 'pointermove' : kind,
                        pointerId,
                        domEvent,
                        fromCanvasDom,
                        hoverEpoch,
                        resolve,
                        reject
                    };
                    supersededResolve();
                });
            }
        } else if (kind === 'pointerleave' || kind === 'pointercancel') {
            // Cancel any in-flight hover pick once the pointer leaves or is cancelled.
            hoverEpoch = this._bumpHoverEpoch(pointerId);
        }

        // Synchronous fast-path when queue is idle.
        if (!this._processing && this._queue.length === 0) {
            try {
                const maybeAsync = this._executeTask(kind, pointerId, domEvent, fromCanvasDom, hoverEpoch);
                if (!maybeAsync) {
                    return Promise.resolve();
                }
                this._processing = true;
                return maybeAsync.finally(() => {
                    this._processing = false;
                    this._drainQueue();
                });
            } catch (error) {
                return Promise.reject(error);
            }
        }

        return new Promise<void>((resolve, reject) => {
            this._queue.push({
                kind,
                pointerId,
                domEvent,
                fromCanvasDom,
                hoverEpoch,
                resolve,
                reject
            });
            if (kind === 'pointerdown') {
                this._syncWindowListeners();
            }
            this._drainQueue();
        });
    }

    private _drainQueue(): void {
        if (this._processing) {
            return;
        }

        while (this._queue.length > 0) {
            const task = this._queue.shift()!;
            if (this._disposed) {
                task.resolve();
                continue;
            }

            try {
                const maybeAsync = this._executeTask(
                    task.kind,
                    task.pointerId,
                    task.domEvent,
                    task.fromCanvasDom,
                    task.hoverEpoch
                );
                if (maybeAsync) {
                    this._processing = true;
                    maybeAsync.then(
                        () => {
                            this._processing = false;
                            task.resolve();
                            this._drainQueue();
                        },
                        (error) => {
                            this._processing = false;
                            task.reject(error);
                            this._drainQueue();
                        }
                    );
                    return;
                }
                task.resolve();
            } catch (error) {
                task.reject(error);
            }
        }
    }

    // -----------------------------------------------------------------------
    // Coordinate Extraction & Backend Picking
    // -----------------------------------------------------------------------

    private _getCanvasCoords(domEvent: DomPointerEventLike): {
        x: number;
        y: number;
        width: number;
        height: number;
    } {
        const canvas = this._canvas;
        const gd = this._app.graphicsDevice as
            { width?: number; height?: number; clientRect?: { width: number; height: number } } | null | undefined;

        let rect: CanvasRectLike | null = null;
        if (canvas && typeof canvas.getBoundingClientRect === 'function') {
            rect = canvas.getBoundingClientRect();
        }

        const width =
            (rect && rect.width > 0 ? rect.width : 0) ||
            canvas?.clientWidth ||
            canvas?.width ||
            gd?.clientRect?.width ||
            gd?.width ||
            1;
        const height =
            (rect && rect.height > 0 ? rect.height : 0) ||
            canvas?.clientHeight ||
            canvas?.height ||
            gd?.clientRect?.height ||
            gd?.height ||
            1;

        let x: number;
        let y: number;
        if (rect && domEvent.clientX !== undefined && domEvent.clientY !== undefined) {
            x = domEvent.clientX - rect.left;
            y = domEvent.clientY - rect.top;
        } else if (domEvent.offsetX !== undefined && domEvent.offsetY !== undefined) {
            x = domEvent.offsetX;
            y = domEvent.offsetY;
        } else {
            x = domEvent.clientX ?? 0;
            y = domEvent.clientY ?? 0;
        }

        return { x, y, width, height };
    }

    private _pickAt(x: number, y: number, width: number, height: number): Promise<PickHit | null> | PickHit | null {
        if (isOccludedByElementInput(this._app)) {
            return null;
        }
        const backend = this._customBackend ?? (this._gpuBackend ??= createGpuPicker());
        return backend.pick(x, y, width, height, this._app);
    }

    private _resolveChainFromHit(hit: PickHit | null): EntityNode[] {
        if (!hit || !hit.entity) {
            return [];
        }

        let cur: GraphNode | null = hit.entity;
        while (cur !== null) {
            const registered = this._hostByEntity.get(cur);
            if (registered && isHostNodeInteractive(registered)) {
                return buildReactHostChain(registered);
            }
            cur = cur.parent;
        }
        return [];
    }

    // -----------------------------------------------------------------------
    // Task Execution (Sync Fast-Path + Async Continuation)
    // -----------------------------------------------------------------------

    private _executeTask(
        kind: QueuedTaskKind,
        pointerId: number,
        domEvent: DomPointerEventLike,
        fromCanvasDom: boolean,
        hoverEpoch: number
    ): Promise<void> | null {
        switch (kind) {
            case 'pointermove':
                return this._handlePointerMove(pointerId, domEvent, hoverEpoch, true);
            case 'frame-hover':
                return this._handlePointerMove(pointerId, domEvent, hoverEpoch, false);
            case 'pointerdown':
                return this._handlePointerDown(pointerId, domEvent);
            case 'pointerup':
                return this._handlePointerUp(pointerId, domEvent);
            case 'pointercancel':
                this._handlePointerCancel(pointerId, domEvent);
                return null;
            case 'pointerleave':
                this._handlePointerLeave(pointerId, domEvent);
                return null;
            case 'dblclick':
                return this._handleDblClick(domEvent, fromCanvasDom);
            case 'wheel':
                return this._handleWheel(domEvent);
        }
    }

    private _handlePointerMove(
        pointerId: number,
        domEvent: DomPointerEventLike,
        hoverEpoch: number,
        dispatchMoveEvent: boolean
    ): Promise<void> | null {
        // Captured pointer routes directly to the capturing host without GPU picking.
        const captured = this._captures.get(pointerId);
        if (captured && isHostNodeInteractive(captured)) {
            if (!dispatchMoveEvent) {
                return null;
            }
            const chain = buildReactHostChain(captured);
            if (chain.length > 0) {
                const press = this._activePresses.get(pointerId);
                runWithPriority(ContinuousEventPriority, () => {
                    this._dispatchBubble(chain, 'onPointerMove', press?.downHit ?? null, domEvent);
                });
            }
            return null;
        }

        if (this._demand.hover === 0) {
            return null;
        }

        // Drop already-superseded hover task before starting a GPU pick.
        if (hoverEpoch !== (this._hoverEpochs.get(pointerId) ?? 0)) {
            return null;
        }

        const coords = this._getCanvasCoords(domEvent);
        if (dispatchMoveEvent) {
            this._lastPointerEvents.set(pointerId, snapshotDomEvent(domEvent));
        }

        const result = this._pickAt(coords.x, coords.y, coords.width, coords.height);

        return finishPick(result, (hit) => {
            if (this._disposed) {
                return;
            }
            // Discard stale hover result if superseded by a newer move/leave/cancel.
            if (hoverEpoch !== (this._hoverEpochs.get(pointerId) ?? 0)) {
                return;
            }
            if (this._captures.has(pointerId)) {
                return;
            }

            const nextChain = this._resolveChainFromHit(hit);
            const prevChain = filterLiveChain(this._hoverChains.get(pointerId) ?? []);
            const changed = !chainsEqual(prevChain, nextChain);

            if (changed) {
                if (nextChain.length > 0) {
                    this._hoverChains.set(pointerId, nextChain);
                } else {
                    this._hoverChains.delete(pointerId);
                }
            }

            if (!changed && (!dispatchMoveEvent || nextChain.length === 0)) {
                return;
            }

            runWithPriority(ContinuousEventPriority, () => {
                if (changed) {
                    this._dispatchHoverDiff(prevChain, nextChain, hit, domEvent);
                }
                if (dispatchMoveEvent && nextChain.length > 0) {
                    this._dispatchBubble(filterLiveChain(nextChain), 'onPointerMove', hit, domEvent);
                }
            });
        });
    }

    private _handlePointerDown(pointerId: number, domEvent: DomPointerEventLike): Promise<void> | null {
        const coords = this._getCanvasCoords(domEvent);
        const button = domEvent.button ?? 0;

        const captured = this._captures.get(pointerId);
        this._inFlightPresses.add(pointerId);
        this._syncWindowListeners();
        let result: Promise<PickHit | null> | PickHit | null;
        try {
            result =
                captured && isHostNodeInteractive(captured)
                    ? ({ entity: captured.target! } as PickHit)
                    : this._pickAt(coords.x, coords.y, coords.width, coords.height);
        } catch (err) {
            this._inFlightPresses.delete(pointerId);
            this._syncWindowListeners();
            throw err;
        }

        const finish = (hit: PickHit | null): void => {
            this._inFlightPresses.delete(pointerId);
            if (this._disposed) {
                this._syncWindowListeners();
                return;
            }

            const downChain =
                captured && isHostNodeInteractive(captured)
                    ? buildReactHostChain(captured)
                    : this._resolveChainFromHit(hit);

            this._activePresses.set(pointerId, {
                button,
                downX: coords.x,
                downY: coords.y,
                downChain,
                downHit: hit
            });
            this._syncWindowListeners();

            if (downChain.length > 0) {
                runWithPriority(DiscreteEventPriority, () => {
                    this._dispatchBubble(downChain, 'onPointerDown', hit, domEvent);
                });
            }
        };

        if (isPromiseLike(result)) {
            return Promise.resolve(result).then(finish, (err: unknown) => {
                this._inFlightPresses.delete(pointerId);
                this._syncWindowListeners();
                throw err;
            });
        }

        finish(result);
        return null;
    }

    private _handlePointerUp(pointerId: number, domEvent: DomPointerEventLike): Promise<void> | null {
        const coords = this._getCanvasCoords(domEvent);
        const button = domEvent.button ?? 0;
        const captured = this._captures.get(pointerId);
        const capturedAlive = captured !== undefined && isHostNodeInteractive(captured);

        const result = capturedAlive ? null : this._pickAt(coords.x, coords.y, coords.width, coords.height);

        return finishPick(result, (pickedHit) => {
            if (this._disposed) {
                return;
            }

            const press = this._activePresses.get(pointerId);
            this._activePresses.delete(pointerId);

            const currentCaptured = this._captures.get(pointerId);
            const useCapture = currentCaptured !== undefined && isHostNodeInteractive(currentCaptured);
            const hit = useCapture ? (press?.downHit ?? null) : pickedHit;
            const upChain = useCapture ? buildReactHostChain(currentCaptured) : this._resolveChainFromHit(pickedHit);

            try {
                runWithPriority(DiscreteEventPriority, () => {
                    if (upChain.length > 0) {
                        this._dispatchBubble(upChain, 'onPointerUp', hit, domEvent);
                    }

                    if (!press) {
                        return;
                    }
                    const withinDistance =
                        Math.hypot(coords.x - press.downX, coords.y - press.downY) <= this._clickDistance;
                    if (press.button !== button || !withinDistance) {
                        this._lastClick = null;
                        if (!withinDistance) {
                            this._lastDragRejectTime = getNow();
                            this._lastDragRejectButton = button;
                        }
                        return;
                    }

                    // Pointer-up handlers may have removed nodes from either chain.
                    const nca = findNearestCommonAncestor(filterLiveChain(press.downChain), filterLiveChain(upChain));
                    if (!nca) {
                        this._lastClick = null;
                        return;
                    }
                    const clickChain = buildReactHostChain(nca);
                    this._dispatchBubble(clickChain, 'onClick', hit, domEvent);
                    this._lastClick = { button, x: coords.x, y: coords.y, chain: clickChain, time: getNow() };
                });
            } finally {
                if (this._captures.has(pointerId)) {
                    this._clearCapture(pointerId);
                }
                this._syncListeners();
            }
        });
    }

    private _handlePointerCancel(pointerId: number, domEvent: DomPointerEventLike): void {
        const captured = this._captures.get(pointerId);
        const press = this._activePresses.get(pointerId);
        const prevHover = filterLiveChain(this._hoverChains.get(pointerId) ?? []);

        this._clearCapture(pointerId);
        this._activePresses.delete(pointerId);
        this._hoverChains.delete(pointerId);
        this._lastPointerEvents.delete(pointerId);

        let cancelChain: EntityNode[];
        if (captured && isHostNodeInteractive(captured)) {
            cancelChain = buildReactHostChain(captured);
        } else if (press) {
            cancelChain = filterLiveChain(press.downChain);
        } else {
            cancelChain = prevHover;
        }

        try {
            if (cancelChain.length > 0) {
                runWithPriority(DiscreteEventPriority, () => {
                    this._dispatchBubble(cancelChain, 'onPointerCancel', press?.downHit ?? null, domEvent);
                });
            }

            if (prevHover.length > 0) {
                const liveHover = filterLiveChain(prevHover);
                if (liveHover.length > 0) {
                    runWithPriority(ContinuousEventPriority, () => {
                        this._dispatchHoverDiff(liveHover, [], null, domEvent);
                    });
                }
            }
        } finally {
            this._syncListeners();
        }
    }

    private _handlePointerLeave(pointerId: number, domEvent: DomPointerEventLike): void {
        this._lastPointerEvents.delete(pointerId);

        if (this._captures.has(pointerId)) {
            return;
        }

        const prevHover = filterLiveChain(this._hoverChains.get(pointerId) ?? []);
        if (prevHover.length === 0) {
            this._hoverChains.delete(pointerId);
            return;
        }

        this._hoverChains.delete(pointerId);
        runWithPriority(ContinuousEventPriority, () => {
            this._dispatchHoverDiff(prevHover, [], null, domEvent);
        });
    }

    private _handleDblClick(domEvent: DomPointerEventLike, fromCanvasDom: boolean): Promise<void> | null {
        const button = domEvent.button ?? 0;

        // Ignore browser-synthesized canvas dblclick immediately following a drag that exceeded clickDistance.
        if (
            fromCanvasDom &&
            this._lastDragRejectButton === button &&
            getNow() - this._lastDragRejectTime <= DRAG_DBLCLICK_SUPPRESS_MS
        ) {
            return null;
        }

        const coords = this._getCanvasCoords(domEvent);
        const result = this._pickAt(coords.x, coords.y, coords.width, coords.height);

        return finishPick(result, (hit) => {
            if (this._disposed) {
                return;
            }

            const chain = this._resolveChainFromHit(hit);
            if (chain.length === 0) {
                return;
            }

            let dispatchChain = chain;
            const lastClick = this._lastClick;
            if (
                lastClick &&
                lastClick.button === button &&
                getNow() - lastClick.time <= DBLCLICK_PAIR_WINDOW_MS &&
                Math.hypot(coords.x - lastClick.x, coords.y - lastClick.y) <= this._clickDistance
            ) {
                const liveLast = filterLiveChain(lastClick.chain);
                const nca = findNearestCommonAncestor(liveLast, chain);
                if (nca && isHostNodeInteractive(nca)) {
                    dispatchChain = buildReactHostChain(nca);
                } else if (fromCanvasDom) {
                    return;
                }
            }

            if (dispatchChain.length > 0) {
                runWithPriority(DiscreteEventPriority, () => {
                    this._dispatchBubble(dispatchChain, 'onDoubleClick', hit, domEvent);
                });
            }
        });
    }

    private _handleWheel(domEvent: DomPointerEventLike): Promise<void> | null {
        const coords = this._getCanvasCoords(domEvent);
        const result = this._pickAt(coords.x, coords.y, coords.width, coords.height);

        return finishPick(result, (hit) => {
            if (this._disposed) {
                return;
            }

            const chain = this._resolveChainFromHit(hit);
            if (chain.length > 0) {
                runWithPriority(ContinuousEventPriority, () => {
                    this._dispatchBubble(chain, 'onWheel', hit, domEvent);
                });
            }
        });
    }

    // -----------------------------------------------------------------------
    // Pointer Capture
    // -----------------------------------------------------------------------

    private _setPointerCapture(pointerId: number, hostNode: EntityNode): void {
        if (this._disposed || !isHostNodeInteractive(hostNode)) {
            return;
        }
        this._captures.set(pointerId, hostNode);
        try {
            this._canvas?.setPointerCapture?.(pointerId);
        } catch {
            // Synthetic or inactive pointers can still use virtual capture.
        }
        this._syncListeners();
    }

    private _releasePointerCapture(pointerId: number, hostNode: EntityNode): void {
        if (this._captures.get(pointerId) !== hostNode) {
            return;
        }
        this._clearCapture(pointerId);
        this._syncListeners();
    }

    private _clearCapture(pointerId: number): void {
        this._captures.delete(pointerId);
        try {
            this._canvas?.releasePointerCapture?.(pointerId);
        } catch {
            // The canvas may no longer hold native capture.
        }
    }

    // -----------------------------------------------------------------------
    // W3C Event Dispatch Primitives
    // -----------------------------------------------------------------------

    private _dispatchHoverDiff(
        prevChain: readonly EntityNode[],
        nextChain: readonly EntityNode[],
        hit: PickHit | null,
        domEvent: DomPointerEventLike
    ): void {
        const nca = findNearestCommonAncestor(prevChain, nextChain);
        // Out and over bubble through the common ancestor. Leave and enter skip it.
        if (prevChain.length && isHostNodeInteractive(prevChain[0])) {
            this._dispatchBubble(prevChain, 'onPointerOut', null, domEvent, nca);
        }
        for (const node of prevChain) {
            if (node === nca) {
                break;
            }
            this._dispatchDirect(node, 'onPointerLeave', null, domEvent);
        }

        if (nextChain.length && isHostNodeInteractive(nextChain[0])) {
            this._dispatchBubble(nextChain, 'onPointerOver', hit, domEvent, nca);
        }
        const enterEnd = nca ? nextChain.indexOf(nca) : nextChain.length;
        for (let i = enterEnd - 1; i >= 0; i--) {
            this._dispatchDirect(nextChain[i], 'onPointerEnter', hit, domEvent);
        }
    }

    private _createEvent(
        node: EntityNode,
        handlerKey: PointerEventKey,
        hit: PickHit | null,
        domEvent: DomPointerEventLike
    ): PlayCanvasPointerEvent {
        return new PlayCanvasPointerEvent({
            type: POINTER_EVENTS[handlerKey].type,
            target: node.target!,
            currentHostNode: node,
            hit,
            nativeEvent: domEvent,
            captureBridge: this._captureBridge
        });
    }

    private _dispatchBubble(
        chain: readonly EntityNode[],
        handlerKey: PointerEventKey,
        hit: PickHit | null,
        domEvent: DomPointerEventLike,
        through: EntityNode | null = null
    ): void {
        let event: PlayCanvasPointerEvent | undefined;
        for (const node of chain) {
            const fn = isHostNodeInteractive(node) && node.pointerHandlers?.get(handlerKey)?.fn;
            if (fn) {
                event ??= this._createEvent(chain[0], handlerKey, hit, domEvent);
                event._setCurrentTarget(node.target!, node);
                fn(event);
                if (event.isPropagationStopped) {
                    break;
                }
            }
            if (node === through) {
                break;
            }
        }
    }

    private _dispatchDirect(
        node: EntityNode,
        handlerKey: PointerEventKey,
        hit: PickHit | null,
        domEvent: DomPointerEventLike
    ): void {
        const fn = isHostNodeInteractive(node) && node.pointerHandlers?.get(handlerKey)?.fn;
        if (fn) {
            fn(this._createEvent(node, handlerKey, hit, domEvent));
        }
    }
}
