import { AppBase, NullGraphicsDevice } from 'playcanvas';
import type { Entity, GraphNode } from 'playcanvas';
import { StrictMode, act, createElement } from 'react';
import type { ReactNode } from 'react';

import { createRoot } from './reconciler/create-root.ts';
import type { CreateRootOptions } from './reconciler/create-root.ts';
import { POINTER_EVENT_KEYS } from './reconciler/host-types.ts';
import type {
    EntityNode,
    PhysicsQueueLike,
    PlayCanvasRoot,
    PointerEventKey,
    PointerRegistryLike,
    RenderContainer
} from './reconciler/host-types.ts';
import { buildAppOptions, fullPreset } from './runtime/presets.ts';
import type { AppStore } from './runtime/store.ts';
import type { ComponentSystemConstructor, FrameloopMode, Preset, ResourceHandlerConstructor } from './runtime/types.ts';

export interface TestCanvasStub {
    width: number;
    height: number;
    clientWidth: number;
    clientHeight: number;
    style: Record<string, string>;
    getBoundingClientRect: () => {
        left: number;
        top: number;
        width: number;
        height: number;
        right: number;
        bottom: number;
    };
    addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
    removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
    dispatchEvent: (event: { type: string; [key: string]: unknown }) => boolean;
}

export interface MockPointerEvent {
    type: PointerEventKey;
    entity: Entity;
    target: Entity;
    currentTarget: Entity;
    stopPropagation: () => void;
    stopImmediatePropagation: () => void;
    readonly propagationStopped: boolean;
    readonly immediatePropagationStopped: boolean;
    [key: string]: unknown;
}

export interface MockPicker extends PointerRegistryLike {
    readonly registeredEntities: Set<EntityNode>;
    fire: (type: PointerEventKey, targetEntity: Entity, extra?: Record<string, unknown>) => MockPointerEvent;
    getHostForEntity: (entity: GraphNode) => EntityNode | undefined;
}

export interface CreateTestRootOptions {
    strictMode?: boolean;
    frameloop?: FrameloopMode;
    presets?: Preset | readonly Preset[];
    systems?: readonly ComponentSystemConstructor[];
    handlers?: readonly ResourceHandlerConstructor[];
    picker?: MockPicker;
    pointer?: PointerRegistryLike | null;
    physics?: PhysicsQueueLike | null;
    width?: number;
    height?: number;
    onUncaughtError?: CreateRootOptions['onUncaughtError'];
    onCaughtError?: CreateRootOptions['onCaughtError'];
    onRecoverableError?: CreateRootOptions['onRecoverableError'];
}

export interface TestRoot {
    readonly app: AppBase;
    readonly root: PlayCanvasRoot;
    readonly container: RenderContainer;
    readonly store: AppStore;
    readonly canvas: TestCanvasStub;
    readonly picker: MockPicker;
    render: (element: ReactNode) => Promise<void>;
    rerender: (element: ReactNode) => Promise<void>;
    unmount: () => Promise<void>;
    stepFrame: (dt?: number, shouldRender?: boolean) => void;
    firePointer: (type: PointerEventKey, targetEntity: Entity, extra?: Record<string, unknown>) => MockPointerEvent;
}

function createCanvasStub(width: number, height: number): TestCanvasStub {
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    return {
        width,
        height,
        clientWidth: width,
        clientHeight: height,
        style: {},
        getBoundingClientRect() {
            return { left: 0, top: 0, width, height, right: width, bottom: height };
        },
        addEventListener(type, listener) {
            let set = listeners.get(type);
            if (!set) {
                set = new Set();
                listeners.set(type, set);
            }
            set.add(listener);
        },
        removeEventListener(type, listener) {
            listeners.get(type)?.delete(listener);
        },
        dispatchEvent(event) {
            const set = listeners.get(event.type);
            if (!set) return true;
            for (const listener of Array.from(set)) {
                if (typeof listener === 'function') {
                    listener(event as unknown as Event);
                } else {
                    listener.handleEvent(event as unknown as Event);
                }
            }
            return true;
        }
    };
}

/**
 * Synchronous in-memory mock picker & pointer registry for pure-Node tests.
 */
export function createMockPicker(): MockPicker {
    const hostByEntity = new WeakMap<GraphNode, EntityNode>();
    const registeredEntities = new Set<EntityNode>();

    const syncHandlers = (node: EntityNode, props: Record<string, unknown>): void => {
        let map = node.pointerHandlers;
        for (const key of POINTER_EVENT_KEYS) {
            const fn = props[key];
            if (typeof fn === 'function') {
                if (!map) {
                    map = new Map();
                    node.pointerHandlers = map;
                }
                const slot = map.get(key);
                if (slot) {
                    slot.fn = fn as (event: unknown) => void;
                } else {
                    map.set(key, { fn: fn as (event: unknown) => void });
                }
            } else if (map?.has(key)) {
                map.delete(key);
            }
        }
    };

    return {
        registeredEntities,
        registerEntity(node) {
            if (node.target) {
                hostByEntity.set(node.target, node);
            }
            registeredEntities.add(node);
            syncHandlers(node, node.props);
        },
        unregisterEntity(node) {
            if (node.target) {
                if (hostByEntity.get(node.target) === node) {
                    hostByEntity.delete(node.target);
                }
            }
            registeredEntities.delete(node);
            node.pointerHandlers?.clear();
        },
        updateHandlers(node, _prevProps, nextProps) {
            syncHandlers(node, nextProps);
        },
        getHostForEntity(entity) {
            return hostByEntity.get(entity);
        },
        fire(type, targetEntity, extra = {}) {
            let propagationStopped = false;
            let immediatePropagationStopped = false;

            const event: MockPointerEvent = {
                ...extra,
                type,
                entity: targetEntity,
                target: targetEntity,
                currentTarget: targetEntity,
                stopPropagation() {
                    propagationStopped = true;
                },
                stopImmediatePropagation() {
                    propagationStopped = true;
                    immediatePropagationStopped = true;
                },
                get propagationStopped() {
                    return propagationStopped;
                },
                get immediatePropagationStopped() {
                    return immediatePropagationStopped;
                }
            };

            // Find innermost registered EntityNode along the PlayCanvas parent chain
            let cursor: GraphNode | null = targetEntity;
            let host: EntityNode | undefined;
            while (cursor && !host) {
                host = hostByEntity.get(cursor);
                cursor = cursor.parent;
            }

            // Bubble along the React host chain (`node -> node.parent`)
            const nonBubbling = type === 'onPointerEnter' || type === 'onPointerLeave';
            let current = host ?? null;
            while (current) {
                if (current.target) {
                    event.currentTarget = current.target;
                }
                const slot = current.pointerHandlers?.get(type);
                if (slot?.fn) {
                    slot.fn(event);
                }
                if (propagationStopped || immediatePropagationStopped || nonBubbling) {
                    break;
                }
                let nextParent = current.parent;
                while (nextParent && nextParent.kind !== 'pc-entity') {
                    nextParent = nextParent.parent;
                }
                current = nextParent as EntityNode | null;
            }

            return event;
        },
        dispose() {
            registeredEntities.clear();
        }
    };
}

/**
 * Pure-Node test harness running real PlayCanvas AppBase + NullGraphicsDevice + React act().
 * Zero jsdom, zero react-dom, zero PlayCanvas mocks.
 */
export function createTestRoot(options: CreateTestRootOptions = {}): TestRoot {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const width = options.width ?? 800;
    const height = options.height ?? 600;
    const canvas = createCanvasStub(width, height);
    const graphicsDevice = new NullGraphicsDevice(canvas as unknown as HTMLCanvasElement);
    const app = new AppBase(canvas as unknown as HTMLCanvasElement);

    const presets: Preset[] = options.presets
        ? Array.isArray(options.presets)
            ? [...options.presets]
            : [options.presets]
        : [fullPreset];

    if (options.systems || options.handlers) {
        presets.push({
            name: 'testOverrides',
            componentSystems: options.systems,
            resourceHandlers: options.handlers
        });
    }

    const appOptions = buildAppOptions(presets, { graphicsDevice }, canvas as unknown as Element);
    app.init(appOptions);

    const picker = options.picker ?? createMockPicker();
    const frameloop = options.frameloop ?? 'manual';

    const root = createRoot(app, {
        frameloop,
        strictMode: options.strictMode,
        pointer: options.pointer !== undefined ? options.pointer : picker,
        physics: options.physics,
        attachInputListeners: false,
        onUncaughtError: options.onUncaughtError,
        onCaughtError: options.onCaughtError,
        onRecoverableError: options.onRecoverableError
    });

    const wrapElement = (element: ReactNode): ReactNode =>
        options.strictMode ? createElement(StrictMode, null, element) : element;

    let destroyed = false;

    const renderElement = async (element: ReactNode): Promise<void> => {
        await act(async () => {
            root.render(wrapElement(element));
        });
    };

    return {
        app,
        root,
        container: root.container,
        store: root.store,
        canvas,
        picker,
        render: renderElement,
        rerender: renderElement,
        async unmount(): Promise<void> {
            if (destroyed) return;
            destroyed = true;
            await act(async () => {
                root.unmount();
            });
            app.destroy();
        },
        stepFrame(dt = 1 / 60, shouldRender = true): void {
            root.store.getState().advance(dt, shouldRender);
        },
        firePointer(type, targetEntity, extra) {
            return picker.fire(type, targetEntity, extra);
        }
    };
}

export { act };
