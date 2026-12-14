import { Entity, Vec3 } from 'playcanvas';
import type { CameraComponent, GraphNode } from 'playcanvas';
import {
    useCallback,
    useContext,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore
} from 'react';
import type { CSSProperties, ComponentType, ReactNode, Ref, RefObject } from 'react';
import { createPortal } from 'react-dom';

import { coerceVec3Into } from '../props/math.ts';
import { HOST_ENTITY, HOST_SUBITEM } from '../reconciler/host-types.ts';
import type { HostNode, SubItemAdapter } from '../reconciler/host-types.ts';
import { StoreContext } from '../runtime/store.ts';
import type { Vec3Input } from '../types/props.ts';

import { OverlayStoreContext } from './overlay-store.ts';
import type { OverlayEntry, OverlayStore } from './overlay-store.ts';

const EMPTY_OVERLAY_ENTRIES: readonly OverlayEntry[] = Object.freeze([]);

function getEmptyOverlaySnapshot(): readonly OverlayEntry[] {
    return EMPTY_OVERLAY_ENTRIES;
}

const HTML_ANCHOR_ADAPTER: SubItemAdapter<unknown, Entity | null> = {
    attach(parent, _props, node) {
        if (parent instanceof Entity) {
            return parent;
        }
        let cur: HostNode | null = node.parent;
        while (cur) {
            if (cur.kind === HOST_ENTITY && cur.target) {
                return cur.target;
            }
            cur = cur.parent;
        }
        return node.container?.rootEntity ?? null;
    },
    detach() {
        // Pure observer anchor: no PlayCanvas scene-graph mutation to tear down.
    }
};

interface HostSubItemAnchorProps {
    __descriptorKey: string;
    __adapter: SubItemAdapter<unknown, Entity | null>;
    ref?: Ref<Entity | null>;
}

const HostSubItemAnchor = HOST_SUBITEM as unknown as ComponentType<HostSubItemAnchorProps>;

function selectPrimaryCamera(cameras: CameraComponent[] | undefined): CameraComponent | null {
    if (!cameras || cameras.length === 0) {
        return null;
    }

    let best: CameraComponent | null = null;
    let bestPriority = -Infinity;
    for (let i = 0; i < cameras.length; i++) {
        const cam = cameras[i];
        if (!cam || !cam.enabled || !cam.entity?.enabled || cam.renderTarget) {
            continue;
        }
        const priority = typeof cam.priority === 'number' ? cam.priority : 0;
        if (best === null || priority >= bestPriority) {
            best = cam;
            bestPriority = priority;
        }
    }
    return best;
}

function isEntityOrDescendant(candidate: GraphNode | null, ancestor: Entity): boolean {
    let cur: GraphNode | null = candidate;
    while (cur) {
        if (cur === ancestor) {
            return true;
        }
        cur = cur.parent;
    }
    return false;
}

function OverlaySlot({ entry }: { entry: OverlayEntry }): ReactNode {
    const { onSlotRef, wrapperClassName, wrapperStyle, children } = entry;

    const attachRef = useCallback(
        (el: HTMLDivElement | null) => {
            onSlotRef?.(el);
        },
        [onSlotRef]
    );

    if (onSlotRef === undefined && wrapperClassName === undefined && wrapperStyle === undefined) {
        return children;
    }

    return (
        <div ref={onSlotRef ? attachRef : undefined} className={wrapperClassName} style={wrapperStyle}>
            {children}
        </div>
    );
}

export interface OverlayHostProps {
    store: OverlayStore;
    container?: HTMLElement | null;
    containerRef?: RefObject<HTMLElement | null>;
}

/**
 * Renders all registered `<Html>` and `<DomPortal>` entries inside `<Application>`'s
 * outer `react-dom` tree via `ReactDOM.createPortal` — zero extra React roots,
 * automatically inheriting outer DOM React Contexts.
 */
export function OverlayHost({ store, container, containerRef }: OverlayHostProps): ReactNode {
    const entries = useSyncExternalStore(store.subscribe, store.getSnapshot, getEmptyOverlaySnapshot);
    const [refTarget, setRefTarget] = useState<HTMLElement | null>(null);

    useLayoutEffect(() => {
        if (!containerRef) {
            return;
        }
        const el = containerRef.current;
        setRefTarget((prev) => (prev === el ? prev : el));
    }, [containerRef]);

    const defaultTarget = container ?? refTarget;

    if (entries.length === 0) {
        return null;
    }

    const portals: ReactNode[] = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const portalTarget = entry.target ?? defaultTarget;
        if (!portalTarget) {
            continue;
        }

        portals.push(createPortal(<OverlaySlot entry={entry} />, portalTarget, entry.id));
    }

    return portals;
}

export interface DomPortalProps {
    target?: Element | null;
    children?: ReactNode;
}

/**
 * Portals DOM children from inside the PlayCanvas 3D tree into `<Application>`'s
 * outer `react-dom` tree (or a custom DOM `target`). Gracefully no-ops in headless `createRoot`.
 */
export function DomPortal({ target, children }: DomPortalProps): null {
    const store = useContext(OverlayStoreContext);
    const id = useId();

    useLayoutEffect(() => {
        if (!store) {
            return;
        }
        store.upsert({ id, target, children });
    }, [store, id, target, children]);

    useLayoutEffect(() => {
        if (!store) {
            return;
        }
        return () => {
            store.remove(id);
        };
    }, [store, id]);

    return null;
}

export interface HtmlProps {
    center?: boolean;
    offset?: Vec3Input;
    className?: string;
    style?: CSSProperties;
    occlude?: boolean;
    zIndexRange?: readonly [number, number];
    children?: ReactNode;
}

interface HtmlProjectionOptions {
    center: boolean;
    offset: Vec3Input | undefined;
    occlude: boolean;
    zIndexRange: readonly [number, number] | undefined;
    display: string;
    userZIndex: string;
}

/**
 * Anchors DOM content to its enclosing PlayCanvas `Entity` via a single-tree `OverlayStore`
 * portal and projects world-to-screen coordinates directly on `app.on('postrender')`
 * with zero React renders per frame. Gracefully no-ops in headless `createRoot`.
 */
export function Html({
    center = false,
    offset,
    className,
    style,
    occlude = false,
    zIndexRange,
    children
}: HtmlProps): ReactNode {
    const store = useContext(OverlayStoreContext);
    const appStore = useContext(StoreContext);
    const id = useId();

    const entityRef = useRef<Entity | null>(null);
    const slotRef = useRef<HTMLDivElement | null>(null);
    const projectRef = useRef<(() => void) | null>(null);
    const optionsRef = useRef<HtmlProjectionOptions>({
        center: false,
        offset: undefined,
        occlude: false,
        zIndexRange: undefined,
        display: '',
        userZIndex: ''
    });

    const userDisplay = typeof style?.display === 'string' ? style.display : '';
    const userZIndex = style?.zIndex !== undefined ? String(style.zIndex) : '';

    useLayoutEffect(() => {
        optionsRef.current = {
            center,
            offset,
            occlude,
            zIndexRange,
            display: userDisplay,
            userZIndex
        };
        projectRef.current?.();
    }, [center, offset, occlude, zIndexRange, userDisplay, userZIndex]);

    const onSlotRef = useCallback((el: HTMLDivElement | null) => {
        slotRef.current = el;
        if (el) {
            projectRef.current?.();
        }
    }, []);

    const onEntityRef = useCallback((entity: Entity | null) => {
        entityRef.current = entity;
        if (entity) {
            projectRef.current?.();
        }
    }, []);

    const wrapperStyle = useMemo<CSSProperties>(() => {
        const merged: CSSProperties = {
            position: 'absolute',
            top: 0,
            left: 0,
            pointerEvents: 'auto',
            willChange: 'transform',
            ...style
        };
        // `project()` imperatively owns `display`, `transform`, and (when `zIndexRange` is set)
        // `zIndex` on the wrapper DOM node; strip them from React's style prop so outer DOM
        // style updates never clobber imperative `display: none` when behind camera or occluded.
        delete merged.display;
        delete merged.transform;
        if (zIndexRange) {
            delete merged.zIndex;
        }
        return merged;
    }, [style, zIndexRange]);

    useLayoutEffect(() => {
        if (!store) {
            return;
        }
        store.upsert({
            id,
            children,
            wrapperClassName: className,
            wrapperStyle,
            onSlotRef
        });
    }, [store, id, children, className, wrapperStyle, onSlotRef]);

    useLayoutEffect(() => {
        if (!store) {
            return;
        }
        return () => {
            store.remove(id);
        };
    }, [store, id]);

    useLayoutEffect(() => {
        if (!store || !appStore) {
            return;
        }

        const app = appStore.getState().app;
        const worldPos = new Vec3();
        const screenPos = new Vec3();
        const offsetVec = new Vec3();

        const project = (): void => {
            const el = slotRef.current;
            const entity = entityRef.current;
            if (!el || !entity) {
                return;
            }

            if (!entity.enabled) {
                el.style.display = 'none';
                return;
            }

            const camera = selectPrimaryCamera(app.systems.camera?.cameras);
            if (!camera) {
                el.style.display = 'none';
                return;
            }

            const opts = optionsRef.current;
            worldPos.copy(entity.getPosition());
            if (opts.offset !== undefined && coerceVec3Into(opts.offset, offsetVec)) {
                worldPos.add(offsetVec);
            }

            camera.worldToScreen(worldPos, screenPos);

            if (screenPos.z < 0 || Number.isNaN(screenPos.x) || Number.isNaN(screenPos.y)) {
                el.style.display = 'none';
                return;
            }

            if (opts.occlude && app.systems.rigidbody) {
                const camPos = camera.entity.getPosition();
                const hit = app.systems.rigidbody.raycastFirst(camPos, worldPos);
                if (hit && !isEntityOrDescendant(hit.entity, entity)) {
                    el.style.display = 'none';
                    return;
                }
            }

            el.style.display = opts.display;
            el.style.transform = opts.center
                ? `translate3d(${screenPos.x}px, ${screenPos.y}px, 0) translate(-50%, -50%)`
                : `translate3d(${screenPos.x}px, ${screenPos.y}px, 0)`;

            if (opts.zIndexRange) {
                const [nearZ, farZ] = opts.zIndexRange;
                const camPos = camera.entity.getPosition();
                const dist = worldPos.distance(camPos);
                const near = camera.nearClip || 0.1;
                const far = camera.farClip || 1000;
                const t = Math.max(0, Math.min(1, (dist - near) / Math.max(far - near, 1e-6)));
                el.style.zIndex = String(Math.round(nearZ + (farZ - nearZ) * t));
            } else {
                el.style.zIndex = opts.userZIndex;
            }
        };

        projectRef.current = project;
        app.on('postrender', project);
        project();

        return () => {
            if (projectRef.current === project) {
                projectRef.current = null;
            }
            app.off('postrender', project);
        };
    }, [store, appStore]);

    if (!store) {
        return null;
    }

    return <HostSubItemAnchor __descriptorKey="html-anchor" __adapter={HTML_ANCHOR_ADAPTER} ref={onEntityRef} />;
}
