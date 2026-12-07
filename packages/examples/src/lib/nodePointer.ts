import { MeshInstance, Picker } from 'playcanvas';
import type { AppBase, CameraComponent, GraphNode, GSplatComponent } from 'playcanvas';

/**
 * Pointer events for `<Node>`, the way `<pc-app>` dispatches them on `<pc-node>`: the scene is
 * picked under the pointer, the hit resolves to the nearest `<Node>` at or above it in the model,
 * and the events go to that `<Node>` and the `<Node>`s it is written inside, not up the model's
 * own hierarchy. Two parts that are parent and child in the GLB but siblings in the page are
 * left and entered like siblings.
 *
 * This is a cut-down port of `src/pointer-controller.ts` in playcanvas/web-components, covering
 * `pointerenter`, `pointerleave` and `click`.
 *
 * The library's own pointer events can't stand in. They travel up the entity hierarchy and stop
 * at the ancestor the old and new hit share, so moving from a part onto the part it is a child
 * of fires nothing on the parent; and they are only picked for while some `<Entity>` has a
 * handler (notes/product-viewer.md).
 */

export interface NodeHandlers {
    onPointerEnter?: (event: PointerEvent) => void;
    onPointerLeave?: (event: PointerEvent) => void;
    onClick?: (event: PointerEvent) => void;
}

/** One bound `<Node>`: the `<Node>` it is written inside, and its handlers as of the last render. */
export interface Front {
    parent: Front | null;
    handlers: NodeHandlers;
}

interface Press {
    target: Front | null;
    button: number;
}

interface PointerState {
    /** The `<Node>`s the pointer is inside, innermost first. */
    chain: Front[];
    /** Abandons the hover pick in flight: a newer move makes it stale. */
    supersede: (() => void) | null;
    press: Press | null;
}

const chainOf = (front: Front | null): Front[] => {
    const chain: Front[] = [];
    for (; front; front = front.parent) chain.push(front);
    return chain;
};

class NodePointer {
    private fronts = new Map<GraphNode, Front>();

    private picker: Picker | null = null;

    private canvas: HTMLCanvasElement | null = null;

    private listeners: [EventTarget, string, EventListener, boolean][] = [];

    private pointers = new Map<number, PointerState>();

    /** Picks resolve out of order; their events are dispatched in the order the input arrived. */
    private queue: Promise<void> = Promise.resolve();

    private generation = 0;

    private app: AppBase;

    constructor(app: AppBase) {
        this.app = app;
    }

    add(node: GraphNode, front: Front) {
        this.fronts.set(node, front);
        if (!this.picker) this.connect();
    }

    remove(node: GraphNode) {
        this.fronts.delete(node);
        if (this.fronts.size === 0) this.disconnect();
    }

    private connect() {
        const canvas = this.app.graphicsDevice.canvas as HTMLCanvasElement;
        this.generation++;
        this.canvas = canvas;
        this.picker = new Picker(this.app, canvas.width, canvas.height);
        this.listeners = [
            [canvas, 'pointermove', (event) => this.onPointerMove(event as PointerEvent), false],
            [canvas, 'pointerdown', (event) => this.onPointerDown(event as PointerEvent), false],
            [canvas, 'pointerup', (event) => this.onPointerUp(event as PointerEvent), false],
            [canvas, 'pointerout', (event) => this.onPointerOut(event as PointerEvent), false],
            // A press that ends anywhere but over the canvas is no click.
            [window, 'pointerup', (event) => this.onRelease(event as PointerEvent), true],
            [window, 'pointercancel', (event) => this.onRelease(event as PointerEvent), true]
        ];
        for (const [target, type, handler, capture] of this.listeners) target.addEventListener(type, handler, capture);
    }

    private disconnect() {
        this.generation++;
        for (const [target, type, handler, capture] of this.listeners)
            target.removeEventListener(type, handler, capture);
        this.listeners = [];
        // <Application> may already have destroyed the device on unmount, and the picker with it.
        if (this.app.graphicsDevice) this.picker?.destroy();
        this.picker = null;
        this.canvas = null;
        this.pointers.clear();
        this.queue = Promise.resolve();
    }

    /** Picking renders the scene again, so it only happens while a handler it would serve exists. */
    private demanded(...types: (keyof NodeHandlers)[]): boolean {
        for (const front of this.fronts.values()) {
            if (types.some((type) => front.handlers[type])) return true;
        }
        return false;
    }

    private state(pointerId: number): PointerState {
        let state = this.pointers.get(pointerId);
        if (!state) {
            state = { chain: [], supersede: null, press: null };
            this.pointers.set(pointerId, state);
        }
        return state;
    }

    private enqueue(step: () => void | Promise<void>) {
        const generation = this.generation;
        this.queue = this.queue
            .then(() => {
                if (generation === this.generation) return step();
            })
            .catch((error) => console.error(error));
    }

    /** The nearest `<Node>` at or above a picked node. */
    private targetOf(node: GraphNode | null): Front | null {
        for (; node; node = node.parent) {
            const front = this.fronts.get(node);
            if (front) return front;
        }
        return null;
    }

    private hover(state: PointerState, next: Front | null, source: PointerEvent) {
        const bound = new Set(this.fronts.values());
        const chain = state.chain.filter((front) => bound.has(front));
        const nextChain = chainOf(next);
        state.chain = nextChain;

        const left = chain.filter((front) => !nextChain.includes(front));
        const entered = nextChain.filter((front) => !chain.includes(front));
        for (const front of left) front.handlers.onPointerLeave?.(source);
        for (const front of entered.reverse()) front.handlers.onPointerEnter?.(source);
    }

    private async pick(event: PointerEvent): Promise<GraphNode | null> {
        const generation = this.generation;
        const { app, picker, canvas } = this;
        if (!picker || !canvas) return null;

        const rect = canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        const x = (event.clientX - rect.left) * (canvas.width / rect.width);
        const y = (event.clientY - rect.top) * (canvas.height / rect.height);
        if (picker.width !== canvas.width || picker.height !== canvas.height)
            picker.resize(canvas.width, canvas.height);

        // The camera drawn last is on top, so it is asked first.
        const cameras: CameraComponent[] = app.systems.camera?.cameras ?? [];
        for (let i = cameras.length - 1; i >= 0; i--) {
            const camera = cameras[i];
            if (!camera || camera.renderTarget) continue;
            const { x: left, y: bottom, z: width, w: height } = camera.rect;
            const top = (1 - bottom) * canvas.height - height * canvas.height;
            if (
                x < left * canvas.width ||
                x >= (left + width) * canvas.width ||
                y < top ||
                y >= (1 - bottom) * canvas.height
            )
                continue;

            picker.prepare(camera, app.scene);
            const selection = await picker.getSelectionAsync(x, y);
            if (generation !== this.generation) return null;
            if (selection.length > 0) {
                const item = selection[0];
                return item instanceof MeshInstance ? item.node : (item as GSplatComponent).entity;
            }
            if (camera.clearColorBuffer) return null;
        }
        return null;
    }

    private onPointerMove(event: PointerEvent) {
        if (!this.demanded('onPointerEnter', 'onPointerLeave')) return;
        const state = this.state(event.pointerId);
        state.supersede?.();
        let superseded = false;
        const released = new Promise<null>((resolve) => {
            state.supersede = () => {
                superseded = true;
                resolve(null);
            };
        });
        const pick = this.pick(event);
        this.enqueue(async () => {
            const node = await Promise.race([released, pick]);
            if (superseded) return;
            this.hover(state, this.targetOf(node), event);
        });
    }

    private onPointerDown(event: PointerEvent) {
        const hover = this.demanded('onPointerEnter', 'onPointerLeave');
        if (!hover && !this.demanded('onClick')) return;
        const state = this.state(event.pointerId);
        state.supersede = null;
        const press: Press = { target: null, button: event.button };
        state.press = press;
        const pick = this.pick(event);
        this.enqueue(async () => {
            const target = this.targetOf(await pick);
            if (hover) this.hover(state, target, event);
            press.target = target;
        });
    }

    private onPointerUp(event: PointerEvent) {
        const hover = this.demanded('onPointerEnter', 'onPointerLeave');
        const state = this.state(event.pointerId);
        const press = state.press;
        state.press = null;
        if (!hover && !this.demanded('onClick')) return;
        state.supersede = null;
        const pick = this.pick(event);
        this.enqueue(async () => {
            const target = this.targetOf(await pick);
            if (hover) this.hover(state, target, event);
            if (!press?.target || !target || press.button !== 0 || event.button !== 0) return;
            // A press and a release over different <Node>s click the nearest one holding both.
            const pressed = chainOf(press.target);
            const clicked = chainOf(target).find((front) => pressed.includes(front));
            for (const front of chainOf(clicked ?? null)) front.handlers.onClick?.(event);
        });
    }

    private onPointerOut(event: PointerEvent) {
        const state = this.pointers.get(event.pointerId);
        if (!state) return;
        state.supersede?.();
        state.supersede = null;
        this.enqueue(() => this.hover(state, null, event));
    }

    private onRelease(event: PointerEvent) {
        if (event.target === this.canvas && event.type === 'pointerup') return;
        const state = this.pointers.get(event.pointerId);
        if (state) state.press = null;
    }
}

const controllers = new WeakMap<AppBase, NodePointer>();

/** The one controller of an application, shared by every `<Node>` in it. */
export function nodePointer(app: AppBase): NodePointer {
    let controller = controllers.get(app);
    if (!controller) {
        controller = new NodePointer(app);
        controllers.set(app, controller);
    }
    return controller;
}
