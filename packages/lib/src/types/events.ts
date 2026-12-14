import type * as pc from 'playcanvas';

/**
 * Pointer event delivered to 3D entity handlers (`onClick`, `onPointerEnter`, etc.).
 * Implemented by Phase 3 `PointerManager` and `createMockPicker`.
 */
export interface PlayCanvasPointerEventLike {
    readonly type: string;
    readonly entity: pc.Entity;
    readonly target: pc.Entity;
    readonly currentTarget: pc.Entity;
    readonly hit?: unknown;
    readonly point?: pc.Vec3;
    readonly normal?: pc.Vec3;
    readonly distance?: number;
    readonly clientX?: number;
    readonly clientY?: number;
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
    readonly nativeEvent?: unknown;
    stopPropagation: () => void;
    stopImmediatePropagation: () => void;
    setPointerCapture?: (pointerId?: number) => void;
    releasePointerCapture?: (pointerId?: number) => void;
}

export type PointerEventHandler = (event: PlayCanvasPointerEventLike) => void;

export interface PointerEventHandlers {
    onClick?: PointerEventHandler;
    onDoubleClick?: PointerEventHandler;
    onPointerDown?: PointerEventHandler;
    onPointerUp?: PointerEventHandler;
    onPointerMove?: PointerEventHandler;
    onPointerEnter?: PointerEventHandler;
    onPointerLeave?: PointerEventHandler;
    onPointerOver?: PointerEventHandler;
    onPointerOut?: PointerEventHandler;
    onPointerCancel?: PointerEventHandler;
    onWheel?: PointerEventHandler;
}
