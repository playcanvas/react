import type * as pc from 'playcanvas';

/** What `onClick`, `onPointerEnter` and the other pointer handlers of an entity receive. */
export interface PlayCanvasPointerEvent {
    readonly type: string;
    /** The entity under the pointer. The same as `target`. */
    readonly entity: pc.Entity;
    readonly target: pc.Entity;
    /** The entity whose handler is running. */
    readonly currentTarget: pc.Entity;
    /** What was hit: a mesh instance, or a splat or UI element component. */
    readonly hit?: unknown;
    /** The DOM event this one comes from. */
    readonly nativeEvent: PointerEvent | WheelEvent;
    readonly clientX: number;
    readonly clientY: number;
    readonly button: number;
    readonly buttons: number;
    readonly pointerId: number;
    readonly pointerType: string;
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
    /** Only set for `onWheel`, like the other two. */
    readonly deltaX?: number;
    readonly deltaY?: number;
    readonly deltaZ?: number;
    readonly isPropagationStopped: boolean;
    /** Keeps the event from the entities further up. */
    stopPropagation: () => void;
    /** The same as `stopPropagation()`, as an entity has one handler per event. */
    stopImmediatePropagation: () => void;
    /** Sends the events of this pointer to `currentTarget` until it is released, wherever it moves. */
    setPointerCapture: () => void;
    releasePointerCapture: () => void;
}

export type PointerEventHandler = (event: PlayCanvasPointerEvent) => void;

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

export type PointerEventKey = keyof PointerEventHandlers;
