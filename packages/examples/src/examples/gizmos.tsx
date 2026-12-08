// and its page module, examples/js/gizmos.mjs.
//
// A small scene editor built from the engine's gizmos. The scene is this component's state, and
// the editor edits it in place. Selecting an entity - by clicking it, the icon that stands in for
// a light or camera, or its row in the hierarchy - attaches the gizmos that suit it:
//
// - TranslateGizmo, RotateGizmo or ScaleGizmo, whichever the toolbar has picked
// - BoundingBoxGizmo around a shape, whose handles resize it when the Resize tool is picked
// - LightGizmo on a light, whose handles drag its range and cone angles
// - CameraGizmo on a camera, whose handles drag its clip planes and field of view
//
// An IconGizmo marks the lights and cameras that are not selected, and a ViewCube turns the
// editor camera to look down an axis.
//
// Whatever a gizmo changes is written back to the props of the element it belongs to, so the
// state stays the scene. The panel in the corner shows the selected entity as it is now rendered.
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Render, Script } from '@playcanvas/react/components';
import { useApp, useParent } from '@playcanvas/react/hooks';
import {
    BoundingBoxGizmo,
    CameraGizmo,
    DEVICETYPE_WEBGL2,
    DEVICETYPE_WEBGPU,
    Gizmo,
    IconGizmo,
    LightGizmo,
    math,
    Picker,
    RotateGizmo,
    ScaleGizmo,
    TONEMAP_NEUTRAL,
    TranslateGizmo,
    Vec2,
    Vec3,
    Vec4,
    ViewCube
} from 'playcanvas';
import type { CameraComponent, Entity as PcEntity, GraphNode, MeshInstance, Script as PcScript } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { ComponentProps, Ref } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Sky } from '../lib/Sky.tsx';

import './gizmos.css';

/** A press that travels further than this, in CSS pixels, orbits the camera and selects nothing. */
const CLICK_SLOP = 4;

/** The size of the viewport, in CSS pixels, at which a transform gizmo has its natural size. */
const GIZMO_VIEW_SIZE = 1024;

/** The largest a transform gizmo grows, as the gizmo's size factor, to make up for a small viewport. */
const GIZMO_MAX_SIZE = 2;

/** The aspect ratio below which the editor camera fits the scene to the width of the screen. */
const NARROW_ASPECT = 1.4;

/** The aspect ratio of a phone held upright. */
const PHONE_ASPECT = 0.5;

/** What dragging snaps to while snapping is on: world units, scale factors and degrees. */
const SNAP_LENGTH = 0.25;
const SNAP_ANGLE = 15;

/** The props the light and camera gizmos edit. */
const LIGHT_PROPS = ['range', 'innerConeAngle', 'outerConeAngle'] as const;
const CAMERA_PROPS = ['fov', 'nearClip', 'farClip', 'orthoHeight'] as const;

/** Those of the props that are sizes rather than angles. */
const SIZE_PROPS = new Set<string>(['range', 'nearClip', 'farClip', 'orthoHeight']);

/** The icon of each kind of entity in the hierarchy. */
const ICONS = {
    Render: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
    Light: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
    Camera: 'M3 7h12v10H3zM15 10.5l6-3v9l-6-3z'
};

const TOOL_KEYS: Record<string, Tool> = { 1: 'translate', 2: 'rotate', 3: 'scale', 4: 'resize' };

// The original leaves the backend to <pc-app>, which tries WebGPU and falls back to WebGL 2
const DEVICES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const FOCUS = new Vec3(0.35, 0.3, 0.6);
const PITCH_RANGE = new Vec2(-89.9, 89.9);
const ZOOM_RANGE = new Vec2(1.5, 40);

type Tool = 'translate' | 'rotate' | 'scale' | 'resize';

/** What the editor uses of the camera controls, a script that ships without types. */
type Controls = PcScript & { focusPoint: Vec3; reset(focus: Vec3, position: Vec3): void };
type Vec = [number, number, number];

/** A prop the source gives as a name rather than a literal: `material={orange}`. */
interface Name {
    name: string;
}
type Value = string | number | boolean | number[] | Name;
type Props = Record<string, Value>;

const named = (name: string): Name => ({ name });
const isName = (value: Value): value is Name => typeof value === 'object' && !Array.isArray(value);

/** An entity of the scene and its one component, each as the props it is rendered with, in the order they are written. */
type Item = { entity: { name: string; position?: Vec; rotation?: Vec; scale?: Vec } } & (
    | { tag: 'Render'; component: Props & { type: ComponentProps<typeof Render>['type'] } }
    | { tag: 'Light'; component: Props & { type: ComponentProps<typeof Light>['type'] } }
    | { tag: 'Camera'; component: Props }
);

/**
 * An item's component. The scene is data, so the props arrive as a record, and the library checks
 * them against the component's schema when it applies them.
 */
function Part({ item, props }: { item: Item; props: Record<string, unknown> }) {
    switch (item.tag) {
        case 'Render':
            return <Render {...props} type={item.component.type} />;
        case 'Light':
            return <Light {...props} type={item.component.type} />;
        case 'Camera':
            return <Camera {...props} />;
    }
}

// The scene to edit. The gizmos write what they change back to these props, so the state is
// always the scene.
const SCENE: Item[] = [
    {
        entity: { name: 'floor', position: [0, -0.1, 0], scale: [5.4, 0.2, 5.4] },
        tag: 'Render',
        component: { type: 'box', material: named('slab'), castShadows: false }
    },
    {
        entity: { name: 'crate', position: [0, 0.7, 0], rotation: [0, 15, 0], scale: [1.4, 1.4, 1.4] },
        tag: 'Render',
        component: { type: 'box', material: named('orange') }
    },
    {
        entity: { name: 'ball', position: [1.3, 0.55, -1.95], scale: [1.1, 1.1, 1.1] },
        tag: 'Render',
        component: { type: 'sphere', material: named('teal') }
    },
    {
        entity: { name: 'pillar', position: [-2.2, 1.1, 0.2], scale: [0.8, 2.2, 0.8] },
        tag: 'Render',
        component: { type: 'cylinder', material: named('cream') }
    },
    {
        entity: { name: 'cone', position: [2, 0.65, 0.9], scale: [1, 1.3, 1] },
        tag: 'Render',
        component: { type: 'cone', material: named('gold') }
    },
    {
        entity: { name: 'capsule', position: [-0.6, 0.35, 2], rotation: [0, 0, 90], scale: [0.7, 0.7, 0.7] },
        tag: 'Render',
        component: { type: 'capsule', material: named('violet') }
    },
    // A light shines along its entity's -y axis. The sun comes from the left of the view, so the
    // shadows fall across the floor to the right.
    {
        entity: { name: 'sun', position: [-1.6, 2.8, -1.2], rotation: [50, -50, 0] },
        tag: 'Light',
        component: {
            type: 'directional',
            intensity: 1,
            castShadows: true,
            shadowDistance: 30,
            shadowResolution: 2048,
            shadowBias: 0.2,
            normalOffsetBias: 0.05
        }
    },
    {
        entity: { name: 'lamp', position: [-1.9, 0.9, 1.3] },
        tag: 'Light',
        component: { type: 'omni', color: [1, 0.72, 0.4], intensity: 3, range: 4 }
    },
    {
        entity: { name: 'spot', position: [2.1, 2.7, -0.8], rotation: [28, 120, 0] },
        tag: 'Light',
        component: {
            type: 'spot',
            color: [0.5, 0.75, 1],
            intensity: 8,
            range: 6,
            innerConeAngle: 18,
            outerConeAngle: 30,
            castShadows: true,
            shadowResolution: 1024,
            shadowBias: 0.2,
            normalOffsetBias: 0.05
        }
    },
    // A second camera. It is off until selected, when it renders into the page's .shot-frame box,
    // in front of the editor camera's view.
    {
        entity: { name: 'shot camera', position: [3, 1.5, -2.6], rotation: [-11, 134, 0] },
        tag: 'Camera',
        component: {
            enabled: false,
            priority: 1,
            clearColor: '#3a404a',
            fov: 40,
            nearClip: 0.5,
            farClip: 9,
            toneMapping: named('TONEMAP_NEUTRAL')
        }
    }
];

// --- Writing back to the state ---

const formatPosition = (value: number) => +value.toFixed(3);
const formatAngle = (value: number) => +value.toFixed(2);
const formatRotation = (value: number) => +value.toFixed(1);

/**
 * Formats a size, such as a scale, a range or a clip distance. A size must not round away to
 * nothing: a camera with a near clip of 0 or an entity with a scale of 0 cannot be drawn, and the
 * handles that drag a size stop short of it. One too small for three decimals keeps its first
 * significant digit.
 */
const formatSize = (value: number) => {
    const rounded = +value.toFixed(3);
    return rounded === 0 && value !== 0 ? +value.toPrecision(1) : rounded;
};

const vector = (value: Vec3, format: (value: number) => number) => [format(value.x), format(value.y), format(value.z)];

/** The values the gizmos can change on an item: its entity's and its component's, formatted as their props. */
interface Values {
    entity: Props;
    component: Props;
}

/** Reads the values the gizmos can change on an item's entity and component. */
const read = (entity: PcEntity): Values => {
    const values: Values = {
        entity: {
            position: vector(entity.getLocalPosition(), formatPosition),
            rotation: vector(entity.getLocalEulerAngles(), formatRotation),
            scale: vector(entity.getLocalScale(), formatSize)
        },
        component: {}
    };
    const format = (prop: string, value: number) => (SIZE_PROPS.has(prop) ? formatSize(value) : formatAngle(value));
    const { light, camera } = entity;
    if (light) {
        for (const prop of LIGHT_PROPS) values.component[prop] = format(prop, light[prop]);
    }
    if (camera) {
        for (const prop of CAMERA_PROPS) values.component[prop] = format(prop, camera[prop]);
    }
    return values;
};

const same = (a: Value | undefined, b: Value | undefined) => String(a) === String(b);

/** A copy of an item whose entity and component props can be written without touching the original's. */
const copy = <T extends Item>(item: T): T => ({
    ...item,
    entity: { ...item.entity },
    component: { ...item.component }
});

interface State {
    scene: Item[];
    /** The name of the selected item, or null. */
    selected: string | null;
    /** The props a gizmo has written during the latest drag, as `entity.position` or `component.range`. */
    edited: ReadonlySet<string>;
}

type Action =
    | { type: 'select'; name: string | null }
    | { type: 'beginEdit' }
    | { type: 'commitEdit'; values: Values; before: Values };

const NONE: ReadonlySet<string> = new Set();

function reduce(state: State, action: Action): State {
    switch (action.type) {
        case 'select':
            return action.name === state.selected ? state : { ...state, selected: action.name, edited: NONE };
        case 'beginEdit':
            return { ...state, edited: NONE };
        case 'commitEdit': {
            const edited = new Set(state.edited);
            const scene = state.scene.map((item) => {
                if (item.entity.name !== state.selected) {
                    return item;
                }
                const next = copy(item);
                for (const part of ['entity', 'component'] as const) {
                    const props = next[part] as Props;
                    for (const [prop, value] of Object.entries(action.values[part])) {
                        // Sets a prop to what a gizmo has made of it, and notes that it changed. A prop
                        // the source leaves to its default stays out until its value moves. Once a drag
                        // has moved a value, it is written even when dragged back to where it began.
                        if (same(value, action.before[part][prop]) && !edited.has(`${part}.${prop}`)) {
                            continue;
                        }
                        edited.add(`${part}.${prop}`);
                        if (!same(props[prop], value)) {
                            props[prop] = value;
                        }
                    }
                }
                return next;
            });
            return { ...state, scene, edited };
        }
    }
}

// --- Camera ---

const center = new Vec3();
const position = new Vec3();

/**
 * Keeps the scene in view. A wide screen fits the floor top to bottom, and a narrower one fits it
 * side to side, with the same view where the two meet. On a screen taller than it is wide that
 * makes the scene small, so the field of view closes in to 45 degrees on a phone held upright,
 * where the corners of the floor run off the sides.
 */
const fitView = () => {
    const aspect = window.innerWidth / window.innerHeight;
    const narrow = aspect < NARROW_ASPECT;
    const fov = narrow ? 45 + 15 * math.clamp((aspect - PHONE_ASPECT) / (1 - PHONE_ASPECT), 0, 1) : 45;
    return { horizontalFov: narrow, fov: +fov.toFixed(1) };
};

// <Entity> has no `tags` prop, so the tag goes on through a ref
const tagEditor = (entity: PcEntity | null) => {
    entity?.tags.add('editor');
};

interface Gizmos {
    transforms: { translate: TranslateGizmo; rotate: RotateGizmo; scale: ScaleGizmo };
    bounds: BoundingBoxGizmo;
    lights: LightGizmo;
    cameras: CameraGizmo;
    icons: IconGizmo;
    dragGizmos: (TranslateGizmo | RotateGizmo | ScaleGizmo | BoundingBoxGizmo | LightGizmo | CameraGizmo)[];
}

/**
 * Sets `enabled` on a component of the entity it is rendered in, after the component itself.
 * <Camera>, <Light> and <Render> drop the prop: they apply what they find on the engine's
 * component class, and `enabled` is an accessor on its base class.
 */
function Enabled({ tag, value }: { tag: Item['tag']; value: boolean }) {
    const entity = useParent();
    useLayoutEffect(() => {
        entity[tag.toLowerCase() as 'render' | 'light' | 'camera']!.enabled = value;
    });
    return null;
}

/**
 * The editor camera. It is a component of its own, and memoized, so that it renders once: an
 * <Entity> sets its position, rotation and scale again every time it renders, which would put the
 * camera back where it started, facing forward, each time the editor's state changed - and during
 * a gizmo's drag the camera controls are off and would not turn it back.
 */
const EditorCamera = memo(function EditorCamera({
    entity,
    controls
}: {
    entity: Ref<PcEntity>;
    controls: Ref<Controls>;
}) {
    return (
        <Entity name="editor camera" ref={entity} position={[5, 3.7, 6.15]}>
            <EditorView />
            {/* The pitch range lets the view cube look straight down the y axis */}
            <Script
                script={CameraControls}
                ref={controls}
                focusPoint={FOCUS}
                pitchRange={PITCH_RANGE}
                zoomRange={ZOOM_RANGE}
                enableFly={false}
            />
        </Entity>
    );
});

/** The editor camera's view, which follows the shape of the window. */
function EditorView() {
    const [view, setView] = useState(fitView);
    useEffect(() => {
        const resize = () => setView(fitView());
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, []);
    // Neutral tone mapping keeps the highlights of the lights from clipping
    return <Camera clearColor="#3a404a" farClip={200} toneMapping={TONEMAP_NEUTRAL} {...view} />;
}

const attach = (gizmo: Gizmo, node: GraphNode | null) => {
    if (node) {
        gizmo.attach(node);
    } else {
        gizmo.detach();
    }
};

export default function Gizmos() {
    return (
        <Application deviceTypes={DEVICES}>
            <Editor />
        </Application>
    );
}

function Editor() {
    const app = useApp();

    const slab = useMaterial({ diffuse: '#7f858e', gloss: 0.55 });
    const orange = useMaterial({ diffuse: '#ff6600', gloss: 0.6 });
    const teal = useMaterial({ diffuse: '#1fb5a8', gloss: 0.85 });
    const cream = useMaterial({ diffuse: '#e9e2d0', gloss: 0.4 });
    const gold = useMaterial({ diffuse: '#f2b632', gloss: 0.6 });
    const violet = useMaterial({ diffuse: '#8a6cf0', gloss: 0.7 });

    /** What the names in the scene's props stand for. */
    const names: Record<string, unknown> = { slab, orange, teal, cream, gold, violet, TONEMAP_NEUTRAL };

    // Start with the move tool on the crate, so there is a gizmo to take hold of
    const [{ scene, selected, edited }, dispatch] = useReducer(reduce, {
        scene: SCENE,
        selected: 'crate',
        edited: NONE
    });

    /** The tool the toolbar has picked: translate, rotate, scale or resize. */
    const [tool, setTool] = useState<Tool>('translate');
    const [space, setSpace] = useState<'world' | 'local'>('world');
    const [snap, setSnap] = useState(false);
    const [shiftHeld, setShiftHeld] = useState(false);

    /** The gizmos, and whether they have been made yet. */
    const gizmos = useRef<Gizmos | null>(null);
    const [ready, setReady] = useState(false);

    const cameraEntity = useRef<PcEntity | null>(null);
    const controls = useRef<Controls>(null);
    const entities = useRef(new Map<string, PcEntity>());
    const shotFrame = useRef<HTMLDivElement>(null);
    const inspector = useRef<HTMLDivElement>(null);

    /** The values of the selected item as its drag began. */
    const before = useRef<Values | null>(null);

    /** The selection as of the latest render, for the listeners below, which are wired once. */
    const current = useRef(selected);
    useLayoutEffect(() => {
        current.current = selected;
    }, [selected]);

    const editorCamera = useCallback((entity: PcEntity | null) => {
        cameraEntity.current = entity;
        tagEditor(entity);
    }, []);

    const select = useCallback((name: string | null) => {
        if (name === current.current) {
            return;
        }
        before.current = null;
        dispatch({ type: 'select', name });
    }, []);

    const toggleSpace = useCallback(() => setSpace((value) => (value === 'world' ? 'local' : 'world')), []);

    /** Moves the editor camera to take in the selected entity, keeping the way it looks. */
    const frame = useCallback(() => {
        const entity = current.current && entities.current.get(current.current);
        if (!entity) {
            return;
        }
        center.copy(entity.getPosition());
        let radius = 0.75;
        if (entity.render) {
            const { aabb } = entity.render.meshInstances[0];
            center.copy(aabb.center);
            radius = aabb.halfExtents.length();
        }
        position
            .copy(cameraEntity.current!.forward)
            .mulScalar(-Math.max(4 * radius, 3))
            .add(center);
        controls.current!.reset(center, position);
    }, []);

    // --- Gizmos, picking and the view cube ---

    useEffect(() => {
        const canvas = app.graphicsDevice.canvas as HTMLCanvasElement;
        const camera = cameraEntity.current!.camera!;
        const selectedEntity = () => (current.current && entities.current.get(current.current)) || null;

        /** Finds the item of the entity a graph node belongs to, or null when the node is not part of the scene. */
        const itemOf = (node: GraphNode | null) => {
            for (let node_ = node; node_; node_ = node_.parent) {
                for (const [name, entity] of entities.current) {
                    if (entity === node_) {
                        return name;
                    }
                }
            }
            return null;
        };

        // The helpers keep the scene's depth, so what hides them draws them faint. Their layer goes
        // before the transform gizmos' layer, which clears the depth to draw on top of everything.
        const helperLayer = Gizmo.createLayer(app, 'Helpers', undefined, true);
        const gizmoLayer = Gizmo.createLayer(app);

        // A press goes to the first gizmo it hits, so the transform gizmos are created first
        const transforms = {
            translate: new TranslateGizmo(camera, gizmoLayer),
            rotate: new RotateGizmo(camera, gizmoLayer),
            scale: new ScaleGizmo(camera, gizmoLayer)
        };
        const bounds = new BoundingBoxGizmo(camera, helperLayer);
        const lights = new LightGizmo(camera, helperLayer);
        const cameras = new CameraGizmo(camera, helperLayer);
        const icons = new IconGizmo(camera, helperLayer);

        const dragGizmos = [...Object.values(transforms), bounds, lights, cameras];
        const all = [...dragGizmos, icons];

        for (const gizmo of dragGizmos) {
            gizmo.snapIncrement = SNAP_LENGTH;
            gizmo.snapAngleIncrement = SNAP_ANGLE;
        }
        lights.useLightColor = true;

        /** Whether a gizmo took the current press, which then neither orbits the camera nor selects. */
        let claimed = false;

        const beginEdit = () => {
            const entity = selectedEntity();
            before.current = entity && read(entity);
            dispatch({ type: 'beginEdit' });
        };

        const commitEdit = () => {
            const entity = selectedEntity();
            if (!entity || !before.current) {
                return;
            }
            dispatch({ type: 'commitEdit', values: read(entity), before: before.current });
        };

        // --- Gizmo events ---

        for (const gizmo of all) {
            // The camera stops orbiting while a gizmo is dragged
            gizmo.on('pointer:down', (_x: number, _y: number, meshInstance: MeshInstance | null) => {
                if (meshInstance) {
                    claimed = true;
                    controls.current!.enabled = false;
                }
            });
            gizmo.on('pointer:up', () => {
                controls.current!.enabled = true;
            });

            // Clicking the icon of a light or camera selects it
            gizmo.on('icon:select', (node: GraphNode) => select(itemOf(node)));
        }

        for (const gizmo of dragGizmos) {
            for (const prefix of ['transform', 'handle']) {
                gizmo.on(`${prefix}:start`, beginEdit);
                gizmo.on(`${prefix}:move`, commitEdit);
                gizmo.on(`${prefix}:end`, commitEdit);
            }
        }

        // --- Picking ---

        const picker = new Picker(app, 1, 1);
        const worldLayer = app.scene.layers.getLayerByName('World')!;

        /** Where the current press began, if it may still turn out to be a click. */
        let press: { id: number; x: number; y: number } | null = null;

        // Ahead of the gizmos, which hear of a press on the canvas before this page does
        const onWindowPointerDown = () => {
            claimed = false;
        };
        window.addEventListener('pointerdown', onWindowPointerDown, true);

        const onPointerDown = (event: PointerEvent) => {
            press = event.button === 0 && !claimed ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
        };
        canvas.addEventListener('pointerdown', onPointerDown);

        const onPointerUp = async (event: PointerEvent) => {
            const click =
                press &&
                press.id === event.pointerId &&
                Math.hypot(event.clientX - press.x, event.clientY - press.y) <= CLICK_SLOP;
            press = null;
            if (!click) {
                return;
            }

            // Render the scene's meshes into the picker, and read back the one under the pointer
            picker.resize(canvas.clientWidth, canvas.clientHeight);
            picker.prepare(camera, app.scene, [worldLayer]);
            const [meshInstance] = await picker.getSelectionAsync(event.offsetX - 1, event.offsetY - 1, 2, 2);
            select(meshInstance ? itemOf((meshInstance as MeshInstance).node) : null);
        };
        canvas.addEventListener('pointerup', onPointerUp);

        // --- Camera ---

        // The shot camera renders its view into the corner of the screen while it is selected, in
        // the box of the page's .shot-frame element
        const fitShot = (shot: CameraComponent) => {
            const box = shotFrame.current!.getBoundingClientRect();
            const view = canvas.getBoundingClientRect();
            shot.rect = new Vec4(
                (box.left - view.left) / view.width,
                (view.bottom - box.bottom) / view.height,
                box.width / view.width,
                box.height / view.height
            );
        };

        // The view cube turns the camera to look down the axis clicked, from as far away as it is now
        const viewCube = new ViewCube(new Vec4(1, 1, 0, 0));
        viewCube.dom.style.removeProperty('margin');
        viewCube.on(ViewCube.EVENT_CAMERAALIGN, (direction: Vec3) => {
            const focus = controls.current!.focusPoint;
            const distance = focus.distance(cameraEntity.current!.getPosition());
            position.copy(direction).mulScalar(distance).add(focus);
            controls.current!.reset(focus, position);
        });

        const onPrerender = () => {
            viewCube.update(cameraEntity.current!.getWorldTransform());
            const shot = selectedEntity()?.camera;
            if (shot) {
                fitShot(shot);
            }
        };
        app.on('prerender', onPrerender);

        const resize = () => {
            // A transform gizmo scales with the side of the viewport the field of view spans, so
            // keep it the same size on screen, short of crowding a small screen
            const side = fitView().horizontalFov ? canvas.clientWidth : canvas.clientHeight;
            for (const gizmo of Object.values(transforms)) {
                gizmo.size = Math.min(GIZMO_VIEW_SIZE / side, GIZMO_MAX_SIZE);
            }
        };
        window.addEventListener('resize', resize);
        resize();

        gizmos.current = { transforms, bounds, lights, cameras, icons, dragGizmos };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the gizmos exist once this effect has built them
        setReady(true);

        return () => {
            gizmos.current = null;
            setReady(false);
            window.removeEventListener('resize', resize);
            window.removeEventListener('pointerdown', onWindowPointerDown, true);
            canvas.removeEventListener('pointerdown', onPointerDown);
            canvas.removeEventListener('pointerup', onPointerUp);
            app.off('prerender', onPrerender);
            viewCube.destroy();
            // <Application> may already have destroyed the app on unmount, and the gizmos with it
            if (!app.graphicsDevice) {
                return;
            }
            for (const gizmo of all) {
                gizmo.destroy();
            }
            picker.destroy();
            app.scene.layers.remove(gizmoLayer);
            app.scene.layers.remove(helperLayer);
        };
    }, [app, select]);

    // --- Selection ---

    useEffect(() => {
        if (!gizmos.current) {
            return;
        }
        const { transforms, bounds, lights, cameras, icons } = gizmos.current;
        const entity = (selected && entities.current.get(selected)) || null;

        for (const [name, gizmo] of Object.entries(transforms)) {
            attach(gizmo, name === tool ? entity : null);
        }

        // The bounds of a shape show whenever it is selected, and take handles to resize it
        attach(bounds, entity?.render ? entity : null);
        bounds.handles = tool === 'resize';
        attach(lights, entity?.light ? entity : null);
        attach(cameras, entity?.camera ? entity : null);

        // The selected light or camera draws its own icon with its shape
        const others = SCENE.filter((item) => item.entity.name !== selected && item.tag !== 'Render');
        icons.attach(others.map((item) => entities.current.get(item.entity.name)!));
    }, [ready, tool, selected]);

    // --- Toolbar ---

    useEffect(() => {
        for (const gizmo of Object.values(gizmos.current?.transforms ?? {})) {
            gizmo.coordSpace = space;
        }
    }, [ready, space]);

    useEffect(() => {
        for (const gizmo of gizmos.current?.dragGizmos ?? []) {
            gizmo.snap = shiftHeld || snap;
        }
    }, [ready, shiftHeld, snap]);

    // On a narrow screen the markup docks along the bottom edge, and the box sits on top of it
    useEffect(() => {
        const observer = new ResizeObserver(() => {
            shotFrame.current!.style.setProperty('--inspector-height', `${inspector.current!.offsetHeight}px`);
        });
        observer.observe(inspector.current!);
        return () => observer.disconnect();
    }, []);

    // --- Keyboard ---

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            setShiftHeld(event.shiftKey);
            if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
                return;
            }
            const key = event.key.toLowerCase();
            if (TOOL_KEYS[key]) {
                setTool(TOOL_KEYS[key]);
            } else if (key === 'l') {
                toggleSpace();
            } else if (key === 'f') {
                frame();
            } else if (key === 'escape') {
                select(null);
            }
        };
        const onKeyUp = (event: KeyboardEvent) => setShiftHeld(event.shiftKey);
        const onBlur = () => setShiftHeld(false);
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', onBlur);
        };
    }, [frame, select, toggleSpace]);

    const item = scene.find(({ entity }) => entity.name === selected);
    const shot = item?.tag === 'Camera' ? item.entity.name : null;

    return (
        <>
            {/* The studio lights the scene dimly, so the lights below do the work, and is never drawn */}
            <Sky
                src={asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp')}
                encoding="rgbe"
                enabled={false}
                lighting
                intensity={0.3}
            />

            {/* The editor's own entities carry the editor tag, and are kept out of the scene's state,
                which keeps them out of the hierarchy and out of reach of the gizmos. The effect
                above adds the gizmos to this camera. */}
            <EditorCamera entity={editorCamera} controls={controls} />
            <Entity name="grid" ref={tagEditor}>
                <Script script={Grid} />
            </Entity>

            {scene.map((item) => {
                const { entity, tag, component } = item;
                const props = Object.fromEntries(
                    Object.entries(component).map(([prop, value]) => [prop, isName(value) ? names[value.name] : value])
                );
                return (
                    <Entity
                        key={entity.name}
                        ref={(node: PcEntity | null) => {
                            if (node) {
                                entities.current.set(entity.name, node);
                            } else {
                                entities.current.delete(entity.name);
                            }
                        }}
                        {...entity}
                    >
                        <Part item={item} props={props} />
                        {/* A camera renders while it is selected, whatever its `enabled` says */}
                        {'enabled' in component && (
                            <Enabled tag={tag} value={entity.name === shot || component.enabled === true} />
                        )}
                    </Entity>
                );
            })}

            {createPortal(
                <>
                    <div className="toolbar editor-glass" role="toolbar" aria-label="Gizmos">
                        <button
                            type="button"
                            data-tool="translate"
                            title="Move (1)"
                            aria-label="Move"
                            aria-pressed={tool === 'translate'}
                            onClick={() => setTool('translate')}
                        >
                            <svg viewBox="0 0 24 24">
                                <path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            data-tool="rotate"
                            title="Rotate (2)"
                            aria-label="Rotate"
                            aria-pressed={tool === 'rotate'}
                            onClick={() => setTool('rotate')}
                        >
                            <svg viewBox="0 0 24 24">
                                <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            data-tool="scale"
                            title="Scale (3)"
                            aria-label="Scale"
                            aria-pressed={tool === 'scale'}
                            onClick={() => setTool('scale')}
                        >
                            <svg viewBox="0 0 24 24">
                                <path d="M4 14h6v6H4zM14 4h6v6M20 4l-8 8" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            data-tool="resize"
                            title="Resize the bounds (4)"
                            aria-label="Resize the bounds"
                            aria-pressed={tool === 'resize'}
                            onClick={() => setTool('resize')}
                        >
                            <svg viewBox="0 0 24 24">
                                <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
                                <path d="M10 10h4v4h-4z" />
                            </svg>
                        </button>
                        <span className="divider"></span>
                        <button
                            type="button"
                            id="space"
                            title="Drag along the world's axes or the entity's own (L)"
                            onClick={toggleSpace}
                        >
                            <svg viewBox="0 0 24 24">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                            </svg>
                            <span id="space-label">{space === 'world' ? 'World' : 'Local'}</span>
                        </button>
                        <button
                            type="button"
                            id="snap"
                            title="Snap to increments (hold Shift)"
                            aria-pressed={snap}
                            onClick={() => setSnap((value) => !value)}
                        >
                            <svg viewBox="0 0 24 24">
                                <path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4" />
                            </svg>
                            <span>Snap</span>
                        </button>
                    </div>
                    <div className="hierarchy editor-glass">
                        <span className="panel-caption">Scene</span>
                        <ul id="entities">
                            {scene.map(({ entity: { name }, tag }) => (
                                <li key={name}>
                                    <button
                                        type="button"
                                        aria-current={name === selected}
                                        onClick={() => select(name)}
                                        onDoubleClick={frame}
                                    >
                                        <svg viewBox="0 0 24 24">
                                            <path d={ICONS[tag]} />
                                        </svg>
                                        {name}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="inspector editor-glass example-panel" ref={inspector}>
                        <span className="panel-caption">Markup</span>
                        <p className="hint" id="hint" hidden={!!item}>
                            Click a shape, or the icon of a light or camera, to select it. Drag a gizmo to edit it, and
                            its handles to resize it.
                        </p>
                        <div className="markup" id="markup" hidden={!item}>
                            {item && (
                                <>
                                    <TagLine tag="Entity" props={item.entity} part="entity" edited={edited} />
                                    <TagLine tag={item.tag} props={item.component} part="component" edited={edited} />
                                    <div>
                                        {'</'}
                                        <span className="tag">Entity</span>
                                        {'>'}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                    <div className="shot-frame" hidden={!shot} ref={shotFrame}>
                        <span>{shot ?? 'shot camera'}</span>
                    </div>
                </>,
                document.body
            )}
        </>
    );
}

// --- Markup panel ---

/** A value as the source writes it. */
const source = (value: Value) => {
    if (typeof value === 'string') {
        return `"${value}"`;
    }
    return `{${isName(value) ? value.name : Array.isArray(value) ? `[${value.join(', ')}]` : value}}`;
};

/**
 * One tag of the markup: the entity's, left open, or its component's, closed. Each prop is kept
 * whole, so the tag wraps between them.
 */
function TagLine({
    tag,
    props,
    part,
    edited
}: {
    tag: string;
    props: Props;
    part: 'entity' | 'component';
    edited: ReadonlySet<string>;
}) {
    const pairs = Object.entries(props);
    const end = part === 'entity' ? '>' : ' />';
    return (
        <div className={part === 'component' ? 'child' : undefined}>
            <span className="pair">
                {'<'}
                <span className="tag">{tag}</span>
                {pairs.length === 0 && end}
            </span>{' '}
            {pairs.map(([name, value], index) => (
                <Fragment key={name}>
                    <span className="pair">
                        <span className="attr">{name}</span>
                        {value !== true && (
                            <>
                                =
                                <span className={edited.has(`${part}.${name}`) ? 'value changed' : 'value'}>
                                    {source(value)}
                                </span>
                            </>
                        )}
                        {index === pairs.length - 1 && end}
                    </span>{' '}
                </Fragment>
            ))}
        </div>
    );
}
