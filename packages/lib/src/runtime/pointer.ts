import { Entity, Picker } from 'playcanvas';
import type { AppBase, CameraComponent, GraphNode } from 'playcanvas';
import { ContinuousEventPriority, DiscreteEventPriority } from 'react-reconciler/constants.js';

import { HOST_ENTITY, POINTER_EVENTS } from '../reconciler/host-types.ts';
import type { EntityNode, HostNode, PointerEventKey, PointerRegistryLike } from '../reconciler/host-types.ts';
import { runWithPriority } from '../reconciler/reconciler.ts';
import type { PlayCanvasPointerEvent, PointerEventHandler } from '../types/events.ts';

import { getDeviceTracker } from './device-tracker.ts';

const CANVAS_EVENTS = [
    'pointermove',
    'pointerdown',
    'pointerup',
    'pointercancel',
    'pointerleave',
    'dblclick',
    'wheel'
] as const;
/** Also listened to on the window, as a pointer can be pressed on the canvas and released outside it. */
const WINDOW_EVENTS = ['pointerup', 'pointercancel'] as const;

const PASSIVE: AddEventListenerOptions = { passive: true };

/** How far a pointer may move between press and release for it to be a click, in CSS pixels. */
const CLICK_DISTANCE = 6;

type EventType = (typeof CANVAS_EVENTS)[number];
type NativeEvent = PointerEvent & WheelEvent;

export interface PickHit {
    readonly entity: Entity;
    /** The mesh instance or component that was hit. */
    readonly hit?: unknown;
}

/** Finds what is at a point of the canvas, in CSS pixels. */
export type PickFunction = (
    x: number,
    y: number,
    width: number,
    height: number
) => PickHit | null | Promise<PickHit | null>;

export interface PointerManagerOptions {
    /** Replaces picking on the GPU, for tests. */
    pick?: PickFunction;
}

interface QueuedEvent {
    type: EventType;
    event: NativeEvent;
    /** Came from the window: the pointer is not over the canvas. */
    outside: boolean;
    done: () => void;
}

/** The entities an event goes to: the one that was hit, then its ancestors in the React tree. */
type Chain = readonly EntityNode[];

interface PointerState {
    hover: Chain;
    press: { button: number; x: number; y: number; chain: Chain; hit: PickHit | null } | null;
    capture: EntityNode | null;
}

type LiveNode = EntityNode & { target: Entity };

function isLive(node: EntityNode | null | undefined): node is LiveNode {
    return node != null && node.mounted && node.target !== null && !node.hiddenByActivity;
}

function findCommon(a: Chain, b: Chain): EntityNode | undefined {
    return a.find((node) => b.includes(node));
}

/** Cameras that draw to the canvas at a point, the last one drawn first. */
function getCamerasAt(app: AppBase, x: number, y: number): CameraComponent[] {
    const cameras = (app.systems.camera?.cameras ?? []).filter(({ enabled, entity, renderTarget, rect }) => {
        const inside = x >= rect.x && x <= rect.x + rect.z && y >= rect.y && y <= rect.y + rect.w;
        return enabled && entity.enabled && !renderTarget && inside;
    });
    return cameras.reverse().sort((a, b) => b.priority - a.priority);
}

/** The UI element that takes input at a point, if there is one. It is above everything in the scene. */
function pickElement(app: AppBase, x: number, y: number, width: number, height: number): PickHit | null {
    // WORKAROUND(playcanvas): ElementInput only records the target element for its own later mouse event,
    // and never for touch. Call its internal hit-test directly when available.
    const input = app.elementInput as unknown as {
        enabled?: boolean;
        _getTargetElementByCoords?: (camera: CameraComponent, x: number, y: number) => { entity: Entity } | null;
    } | null;
    if (input?.enabled && typeof input._getTargetElementByCoords === 'function') {
        for (const camera of getCamerasAt(app, x / width, 1 - y / height)) {
            const element = input._getTargetElementByCoords(camera, x, y);
            if (element) {
                return { entity: element.entity, hit: element };
            }
        }
    }
    return null;
}

/** Picks by drawing the scene into a buffer that holds an id per pixel. Uses no GPU memory until the first pick. */
class GpuPicker {
    private readonly _app: AppBase;
    private _picker: Picker | null = null;
    private _untrack: (() => void) | null = null;

    constructor(app: AppBase) {
        this._app = app;
    }

    readonly pick: PickFunction = async (x, y, width, height) => {
        const app = this._app;
        const pickWidth = Math.max(1, Math.round(width));
        const pickHeight = Math.max(1, Math.round(height));
        for (const camera of getCamerasAt(app, x / width, 1 - y / height)) {
            if (!this._picker) {
                this._picker = new Picker(app, pickWidth, pickHeight);
                this._untrack = getDeviceTracker(app).track(this._picker);
            }
            const picker = this._picker;
            picker.resize(pickWidth, pickHeight);
            picker.prepare(camera, app.scene);
            const [hit] = await picker.getSelectionAsync(x, y);
            if (this._picker !== picker) {
                return null;
            }
            // A splat is picked as its component, which has an entity. A mesh instance has a node
            const { entity, node } = (hit ?? {}) as { entity?: Entity; node?: GraphNode };
            let found: GraphNode | null | undefined = entity ?? node;
            while (found && !(found instanceof Entity)) {
                found = found.parent;
            }
            if (found) {
                return { entity: found, hit };
            }
            if (camera.clearColorBuffer) {
                // It hides what the cameras before it drew
                return null;
            }
        }
        return null;
    };

    destroy(): void {
        this._untrack?.();
        this._picker?.destroy();
        this._picker = null;
    }
}

/**
 * Sends the pointer events of a canvas to the handlers of the entities under the pointer.
 *
 * Reading back what is under the pointer takes a frame or so. Events are therefore queued and handled one at
 * a time, which keeps them in order. While one is handled, only the last move of each pointer waits.
 */
export class PointerManager implements PointerRegistryLike {
    private readonly _app: AppBase;
    private readonly _canvas: HTMLCanvasElement;
    private readonly _gpuPicker: GpuPicker;
    private readonly _pick: PickFunction;

    private readonly _nodes = new Set<EntityNode>();
    private readonly _nodeByEntity = new WeakMap<GraphNode, EntityNode>();
    /** Which kinds of handlers there are. Worked out again when needed after one was added or removed. */
    private _wanted: { hover: boolean; press: boolean; wheel: boolean } | null = null;

    private readonly _pointers = new Map<number, PointerState>();
    private _lastClick: Chain = [];
    private readonly _queue: QueuedEvent[] = [];
    private _running = false;
    private _disposed = false;

    constructor(app: AppBase, canvas: EventTarget, options?: PointerManagerOptions) {
        this._app = app;
        this._canvas = canvas as HTMLCanvasElement;
        this._gpuPicker = new GpuPicker(app);
        this._pick = options?.pick ?? this._gpuPicker.pick;
    }

    registerEntity(node: EntityNode): void {
        if (this._disposed || !node.target) {
            return;
        }
        this._nodeByEntity.set(node.target, node);
        this._nodes.add(node);
        this._wanted = null;
        if (this._nodes.size === 1) {
            CANVAS_EVENTS.forEach((type) => this._canvas.addEventListener(type, this._onCanvasEvent, PASSIVE));
            if (typeof window !== 'undefined') {
                WINDOW_EVENTS.forEach((type) => window.addEventListener(type, this._onWindowEvent, PASSIVE));
            }
            // Off by default, as it costs memory. Without it a splat is not picked
            if (this._app.scene.gsplat) {
                this._app.scene.gsplat.enableIds = true;
            }
        }
    }

    updateHandlers(): void {
        this._wanted = null;
    }

    unregisterEntity(node: EntityNode): void {
        if (node.target && this._nodeByEntity.get(node.target) === node) {
            this._nodeByEntity.delete(node.target);
        }
        this._wanted = null;
        if (this._nodes.delete(node) && this._nodes.size === 0) {
            this._stopListening();
        }
    }

    dispose(): void {
        this._disposed = true;
        this._nodes.clear();
        this._stopListening();
        this._queue.splice(0).forEach(({ done }) => done());
        this._gpuPicker.destroy();
    }

    /** Handles an event as if the canvas had fired it. Resolves once its handlers have run. */
    handleDomEvent(type: string, event: Partial<NativeEvent>, outside = false): Promise<void> {
        return new Promise((done) => {
            if (this._nodes.size === 0) {
                done();
                return;
            }
            const next: QueuedEvent = { type: type as EventType, event: event as NativeEvent, outside, done };
            const last = this._queue.map((queued) => queued.event.pointerId as unknown).lastIndexOf(event.pointerId);
            if (type === 'pointermove' && this._queue[last]?.type === 'pointermove') {
                this._queue[last].done();
                this._queue[last] = next;
            } else {
                this._queue.push(next);
            }
            void this._run();
        });
    }

    private readonly _onCanvasEvent = (event: Event): void => {
        void this.handleDomEvent(event.type, event as NativeEvent);
    };

    private readonly _onWindowEvent = (event: Event): void => {
        if (event.target === this._canvas) {
            return;
        }
        const native = event as NativeEvent;
        const id = native.pointerId ?? 0;
        if (!this._pointers.has(id) && !this._queue.some((queued) => (queued.event.pointerId ?? 0) === id)) {
            return;
        }
        void this.handleDomEvent(event.type, native, true);
    };

    private _stopListening(): void {
        CANVAS_EVENTS.forEach((type) => this._canvas.removeEventListener(type, this._onCanvasEvent));
        if (typeof window !== 'undefined') {
            WINDOW_EVENTS.forEach((type) => window.removeEventListener(type, this._onWindowEvent));
        }
        this._pointers.clear();
        this._lastClick = [];
    }

    private async _run(): Promise<void> {
        if (this._running) {
            return;
        }
        this._running = true;
        for (let next = this._queue.shift(); next; next = this._queue.shift()) {
            try {
                await this._handle(next);
            } catch (error) {
                this._report(error);
            }
            next.done();
        }
        this._running = false;
    }

    private async _handle({ type, event, outside }: QueuedEvent): Promise<void> {
        const id = event.pointerId ?? 0;
        const pointer = this._pointers.get(id) ?? { hover: [], press: null, capture: null };
        this._pointers.set(id, pointer);
        const captured = isLive(pointer.capture) ? this._chainFrom(pointer.capture) : null;
        const { press } = pointer;
        const wanted = this._getWanted();

        switch (type) {
            case 'pointerleave':
                if (!captured) {
                    this._setHover(pointer, [], null, event);
                    if (!press) {
                        this._pointers.delete(id);
                    }
                }
                return;

            case 'pointercancel':
                this._pointers.delete(id);
                this._bubble(captured ?? press?.chain ?? pointer.hover, 'onPointerCancel', press?.hit, event);
                this._setHover(pointer, [], null, event);
                return;

            case 'dblclick':
                this._bubble(this._lastClick, 'onDoubleClick', null, event);
                return;

            case 'pointermove':
                if (!captured && !wanted.hover) {
                    return;
                }
                break;

            case 'wheel':
                if (!wanted.wheel) {
                    return;
                }
                break;

            case 'pointerdown':
                if (!captured && !wanted.press && !wanted.hover) {
                    return;
                }
                break;

            case 'pointerup':
                // Released, whatever happens below
                pointer.press = null;
                pointer.capture = null;
                if (outside && !captured) {
                    this._setHover(pointer, [], null, event);
                    this._pointers.delete(id);
                    return;
                }
                if (!captured && !wanted.press && !wanted.hover) {
                    return;
                }
        }

        const rect = this._canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        let hit = press?.hit ?? null;
        let chain = captured;
        if (!chain) {
            if (rect.width <= 0 || rect.height <= 0) {
                return;
            }
            hit =
                pickElement(this._app, x, y, rect.width, rect.height) ??
                (await this._pick(x, y, rect.width, rect.height));
            if (this._disposed) {
                return;
            }
            chain = this._chainAt(hit?.entity ?? null);
            if (type !== 'wheel') {
                this._setHover(pointer, chain, hit, event);
            }
        }

        switch (type) {
            case 'pointermove':
                this._bubble(chain, 'onPointerMove', hit, event);
                break;
            case 'wheel':
                this._bubble(chain, 'onWheel', hit, event);
                break;
            case 'pointerdown':
                pointer.press = { button: event.button, x, y, chain, hit };
                this._bubble(chain, 'onPointerDown', hit, event);
                break;
            case 'pointerup': {
                this._bubble(chain, 'onPointerUp', hit, event);
                const isClick =
                    press?.button === 0 && event.button === 0 && Math.hypot(x - press.x, y - press.y) <= CLICK_DISTANCE;
                // As in the DOM, a click goes to what the press and the release have in common
                const target = isClick && findCommon(press.chain.filter(isLive), chain.filter(isLive));
                this._lastClick = target ? this._chainFrom(target) : [];
                this._bubble(this._lastClick, 'onClick', hit, event);
                if (outside) {
                    this._setHover(pointer, [], null, event);
                    this._pointers.delete(id);
                }
            }
        }
    }

    private _getWanted(): { hover: boolean; press: boolean; wheel: boolean } {
        if (!this._wanted) {
            this._wanted = { hover: false, press: false, wheel: false };
            for (const { props } of this._nodes) {
                for (const [key, { demand }] of Object.entries(POINTER_EVENTS)) {
                    if (typeof props[key] === 'function') {
                        this._wanted[demand] = true;
                    }
                }
            }
        }
        return this._wanted;
    }

    /** The chain for an entity that was hit: from the closest one, going up, that has handlers. */
    private _chainAt(entity: GraphNode | null): Chain {
        for (let current = entity; current; current = current.parent) {
            const node = this._nodeByEntity.get(current);
            if (isLive(node)) {
                return this._chainFrom(node);
            }
        }
        return [];
    }

    private _chainFrom(start: EntityNode): Chain {
        const chain: EntityNode[] = [];
        let last: HostNode = start;
        for (let node: HostNode | null = start; node; node = node.parent) {
            last = node;
            if (node.kind === HOST_ENTITY && node.parent && isLive(node)) {
                chain.push(node);
            }
        }
        // At the root of a portal, go on from the entity it was opened in
        const host = last.container?.isPortal ? (last.target as Entity) : null;
        return host ? [...chain, ...this._chainAt(host)] : chain;
    }

    private _setHover(pointer: PointerState, next: Chain, hit: PickHit | null, event: NativeEvent): void {
        const previous: Chain = pointer.hover.filter(isLive);
        pointer.hover = next;
        if (previous[0] === next[0]) {
            return;
        }
        const common = findCommon(previous, next);
        const left = common ? previous.slice(0, previous.indexOf(common)) : previous;
        const entered = common ? next.slice(0, next.indexOf(common)) : next;
        const shared = common ? [common] : [];

        this._bubble([...left, ...shared], 'onPointerOut', null, event);
        left.forEach((node) => this._bubble([node], 'onPointerLeave', null, event));
        this._bubble([...entered, ...shared], 'onPointerOver', hit, event);
        [...entered].reverse().forEach((node) => this._bubble([node], 'onPointerEnter', hit, event));
    }

    /** Calls the handlers for one event, from the first node of the chain to the last. */
    private _bubble(chain: Chain, key: PointerEventKey, hit: PickHit | null | undefined, native: NativeEvent): void {
        const target = chain.find(isLive)?.target;
        if (!target || !chain.some((node) => typeof node.props[key] === 'function')) {
            return;
        }
        const { type, demand } = POINTER_EVENTS[key];
        const id = native.pointerId ?? 0;
        let current: EntityNode = chain[0];
        let stopped = false;
        const stop = (): void => {
            stopped = true;
        };

        const event: PlayCanvasPointerEvent = {
            type,
            entity: target,
            target,
            hit: hit?.hit,
            nativeEvent: native,
            clientX: native.clientX,
            clientY: native.clientY,
            button: native.button,
            buttons: native.buttons,
            pointerId: native.pointerId,
            pointerType: native.pointerType,
            altKey: native.altKey,
            ctrlKey: native.ctrlKey,
            metaKey: native.metaKey,
            shiftKey: native.shiftKey,
            deltaX: native.deltaX,
            deltaY: native.deltaY,
            deltaZ: native.deltaZ,
            get currentTarget() {
                return current.target!;
            },
            get isPropagationStopped() {
                return stopped;
            },
            stopPropagation: stop,
            stopImmediatePropagation: stop,
            setPointerCapture: () => {
                const pointer = this._pointers.get(id);
                if (pointer) {
                    pointer.capture = current;
                    this._captureNative('setPointerCapture', id);
                }
            },
            releasePointerCapture: () => {
                const pointer = this._pointers.get(id);
                if (pointer?.capture === current) {
                    pointer.capture = null;
                    this._captureNative('releasePointerCapture', id);
                }
            }
        };

        const priority = demand === 'press' ? DiscreteEventPriority : ContinuousEventPriority;
        runWithPriority(priority, () => {
            for (const node of chain) {
                const handler = node.props[key] as PointerEventHandler | undefined;
                if (typeof handler === 'function' && isLive(node)) {
                    current = node;
                    try {
                        handler(event);
                    } catch (error) {
                        // As in the DOM, one handler that throws does not keep the others from running
                        this._report(error);
                    }
                    if (stopped) {
                        break;
                    }
                }
            }
        });
    }

    private _captureNative(method: 'setPointerCapture' | 'releasePointerCapture', id: number): void {
        try {
            this._canvas[method](id);
        } catch {
            // The browser throws if the pointer was released since. Our own capture ends with that event
        }
    }

    private _report(error: unknown): void {
        if (typeof reportError === 'function') {
            reportError(error);
        } else {
            console.error(error);
        }
    }
}
