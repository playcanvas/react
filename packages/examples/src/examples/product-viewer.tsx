// and its page module, examples/js/product-viewer.mjs.
//
// The drone's parts are <Node>s, and the two things the page does to a part are props on them:
//
// - `materialOverrides` swaps a part's material for a highlight, and leaving the prop out
//   restores whatever the GLB authored. No original materials are cached anywhere.
// - `position` moves a picked part to its exploded pose. Every part is authored on the model
//   origin, so the offset in `explode` is the position override outright, and leaving the prop
//   out returns the part to the assembled pose.
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, SHADOW_PCSS_32F, Vec2, Vec3 } from 'playcanvas';
import type { Entity as PcEntity, GraphNode, StandardMaterial, Texture } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Bloom, CameraFrame, Grading, Rendering, Ssao, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Model } from '../lib/Model.tsx';
import { Node } from '../lib/Node.tsx';
import { Sky } from '../lib/Sky.tsx';

import './product-viewer.css';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> asks for
// WebGL 2 alone unless told.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const FOCUS = new Vec3(0, 0.045, 0);
const PITCH_RANGE = new Vec2(-85, 85);
const ZOOM_RANGE = new Vec2(0.3, 1.8);
// Where the camera starts. A constant, because <Entity> applies its position again whenever it is
// given a new array, and the camera's script has moved it by then.
const CAMERA_POSITION: [number, number, number] = [0.34, 0.38, 0.54];

// Post-processing. ssao.radius is in WORLD UNITS, so it has to be scaled to the subject: this
// drone is only 0.375 m across, and the usual scene-sized radius of 0.5 samples a hemisphere
// wider than the whole model, which returns an almost blank occlusion buffer. 0.035 is the scale
// of the actual crevices here - shell seams, motor rings, arm roots.
//
// The original gives cameraFrame a few values in each of its groups and the rest keep their
// defaults. <Script> assigns a prop whole, so each group here is the script's own with the
// original's values set on it.
const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'neutral',
    samples: 4,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const SSAO = Object.assign(new Ssao(), {
    type: 'combine',
    blurEnabled: true,
    intensity: 0.6,
    radius: 0.035,
    samples: 16,
    power: 3,
    minAngle: 20,
    scale: 1
});
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.04, blurLevel: 4 });
const GRADING = Object.assign(new Grading(), { enabled: true, brightness: 1, contrast: 1.06, saturation: 1.05 });
const VIGNETTE = Object.assign(new Vignette(), {
    enabled: true,
    inner: 0.5,
    outer: 1.4,
    curvature: 0.6,
    intensity: 0.4
});

type Triple = [number, number, number];

interface Part {
    name: string;
    label: string;
    spec: string;
    explode: Triple;
}

/**
 * The parts, in document order. Each is one node of the GLB, fronted by a <Node> so the page can
 * address it: `label` and `spec` are what the details panel reads, and `explode` is where the
 * part travels to when it is picked. Offsets are in meters, +X left, +Y up, +Z forward.
 */
const PARTS: Part[] = [
    // Fuselage
    { name: 'canopy', label: 'Top Shell', spec: 'Satin ABS · 18 g', explode: [0, 0.034, 0] },
    { name: 'sensor', label: 'Sensor Window', spec: 'Smoked perspex · IR-pass', explode: [0, 0.015, 0.018] },
    { name: 'chassis', label: 'Main Chassis', spec: 'Glass-filled nylon · 42 g', explode: [0, -0.03, 0] },
    // The trim band is a child of the chassis, so its offset stacks on the chassis's: it has to
    // travel UP, and far enough to clear the canopy when picked on its own, or it sinks into the
    // shell it is bonded to
    { name: 'trim', label: 'Accent Trim', spec: 'Anodised 6061 aluminium', explode: [0, 0.046, 0] },
    { name: 'battery', label: 'Battery Pack', spec: 'LiPo 4S · 3850 mAh', explode: [0, 0.028, -0.026] },
    { name: 'led-l', label: 'Nav Light · Port', spec: 'Red · 120 mcd', explode: [0.014, -0.008, -0.018] },
    { name: 'led-r', label: 'Nav Light · Starboard', spec: 'Green · 120 mcd', explode: [-0.014, -0.008, -0.018] },
    // Gimbal (nested exactly as the asset nests it: the yoke hangs off the chassis, so picking
    // either one carries the camera, barrel and cover with it. Mostly a forward offset - the
    // chassis it rides on already supplies the downward spread, and stacking both drove it
    // through the feet.)
    { name: 'gimbal', label: 'Gimbal Yoke', spec: 'Machined aluminium · 3-axis', explode: [0, -0.004, 0.038] },
    { name: 'camera', label: 'Camera Housing', spec: '1/1.3-inch CMOS · 48 MP', explode: [0, -0.01, 0.022] },
    { name: 'barrel', label: 'Lens Barrel', spec: '7-element · f/1.7', explode: [0, 0, 0.017] },
    { name: 'lens', label: 'Lens Cover', spec: 'Coated optical glass', explode: [0, 0, 0.023] },
    // Front left rotor assembly
    { name: 'arm-fl', label: 'Arm · Front Left', spec: 'Carbon-reinforced nylon', explode: [0.022, 0.006, 0.022] },
    { name: 'motor-fl', label: 'Motor · Front Left', spec: 'Brushless 1504 · 3800 KV', explode: [0, 0.014, 0] },
    { name: 'prop-fl', label: 'Propeller · Front Left', spec: '152 mm · self-tightening', explode: [0, 0.016, 0] },
    { name: 'foot-fl', label: 'Landing Foot · Front Left', spec: 'Moulded TPE rubber', explode: [0, -0.015, 0] },
    // Front right rotor assembly
    { name: 'arm-fr', label: 'Arm · Front Right', spec: 'Carbon-reinforced nylon', explode: [-0.022, 0.006, 0.022] },
    { name: 'motor-fr', label: 'Motor · Front Right', spec: 'Brushless 1504 · 3800 KV', explode: [0, 0.014, 0] },
    { name: 'prop-fr', label: 'Propeller · Front Right', spec: '152 mm · self-tightening', explode: [0, 0.016, 0] },
    { name: 'foot-fr', label: 'Landing Foot · Front Right', spec: 'Moulded TPE rubber', explode: [0, -0.015, 0] },
    // Rear left rotor assembly
    { name: 'arm-rl', label: 'Arm · Rear Left', spec: 'Carbon-reinforced nylon', explode: [0.022, 0.006, -0.022] },
    { name: 'motor-rl', label: 'Motor · Rear Left', spec: 'Brushless 1504 · 3800 KV', explode: [0, 0.014, 0] },
    { name: 'prop-rl', label: 'Propeller · Rear Left', spec: '152 mm · self-tightening', explode: [0, 0.016, 0] },
    { name: 'foot-rl', label: 'Landing Foot · Rear Left', spec: 'Moulded TPE rubber', explode: [0, -0.015, 0] },
    // Rear right rotor assembly
    { name: 'arm-rr', label: 'Arm · Rear Right', spec: 'Carbon-reinforced nylon', explode: [-0.022, 0.006, -0.022] },
    { name: 'motor-rr', label: 'Motor · Rear Right', spec: 'Brushless 1504 · 3800 KV', explode: [0, 0.014, 0] },
    { name: 'prop-rr', label: 'Propeller · Rear Right', spec: '152 mm · self-tightening', explode: [0, 0.016, 0] },
    { name: 'foot-rr', label: 'Landing Foot · Rear Right', spec: 'Moulded TPE rubber', explode: [0, -0.015, 0] }
];

const labels = new Map(PARTS.map((part) => [part.name, part.label]));

/** Per-frame approach fraction, and the offset in meters at which a part counts as arrived. */
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = REDUCED_MOTION ? 1 : 0.16;
const SETTLED = 0.0002;

/** Where each part is right now, and where `explode` says it goes when picked. */
const HOME = Object.freeze({ x: 0, y: 0, z: 0 });

const channel = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
        .toString(16)
        .padStart(2, '0');

/**
 * The average color of a texture, by letting the canvas downscale it to a single pixel. Needed
 * for a textured part, whose diffuse factor is plain white and so says nothing about how it
 * looks. Texture bytes are already sRGB, as the material colors below are.
 */
const sampleTexture = (texture: Texture): string | null => {
    const source = texture.getSource?.() as CanvasImageSource | null;
    if (!source) return null;
    const scratch = document.createElement('canvas');
    scratch.width = 1;
    scratch.height = 1;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    try {
        ctx.drawImage(source, 0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return `#${channel(r / 255)}${channel(g / 255)}${channel(b / 255)}`;
    } catch {
        return null; // a source the canvas will not take; fall back to the diffuse factor
    }
};

/** What the page reads off the instantiated asset once, before any override is applied. */
interface Manifest {
    /** The material name of each node, by node name. */
    materials: Map<string, string>;
    /** The `/`-separated path of each node, by node name. */
    paths: Map<string, string>;
    /** A part's own color as CSS. */
    swatches: Map<Part, string>;
}

export default function ProductViewer() {
    return (
        <Application deviceTypes={DEVICE_TYPES}>
            <Scene />
        </Application>
    );
}

function Scene() {
    // The hover highlight. A <Node>'s materialOverrides swaps this in, and leaving the prop out
    // puts the GLB's own material back, so no material state is tracked anywhere. A picked part
    // deliberately keeps its own material - being pulled out of the assembly and named in the
    // panel is signal enough, and recoloring it would hide the very material the panel is
    // reporting.
    const hlHover = useMaterial({
        diffuse: [0.07, 0.2, 0.28],
        metalness: 0.3,
        gloss: 0.85,
        useMetalness: true,
        emissive: '#1f8fbe',
        emissiveIntensity: 0.16
    });
    // Selects mesh instance 0 - every part in this asset has exactly one. Only hover recolors a
    // part.
    const HOVER = useMemo(() => ({ 'index:0': hlHover }), [hlHover]);

    /** The bound node of each part, as the original's `part.entity`. */
    const entities = useRef(new Map<Part, PcEntity>()).current;
    const [manifest, setManifest] = useState<Manifest | null>(null);

    // The original's `await whenReady('pc-model')` and `await part.ready()`: by the time the
    // model is ready, every <Node> has bound.
    const onReady = (model: PcEntity) => {
        // The material name and node path of each part, straight from the instantiated asset, so
        // the panel never repeats what the GLB already knows. The original takes them from
        // `pc-model.hierarchy()`, which <Model> has no equivalent of, so the nodes are walked
        // here. The walk starts at the model's own entity, whose name is no part's.
        const materials = new Map<string, string>();
        const paths = new Map<string, string>();
        const collect = (node: GraphNode, path: string) => {
            const slots = (node as PcEntity).render?.meshInstances ?? [];
            if (slots.length > 0) {
                materials.set(node.name, slots[0].material?.name ?? 'none');
            }
            paths.set(node.name, path);
            node.children.forEach((child) => collect(child, `${path}/${child.name}`));
        };
        collect(model, model.name);

        // A part's own color as CSS. StandardMaterial colors are already gamma-space - the glTF
        // loader converts baseColorFactor out of linear on the way in - so these go straight to
        // CSS. Encoding them again washes every swatch out.
        const swatches = new Map<Part, string>();
        for (const part of PARTS) {
            const material = entities.get(part)?.render?.meshInstances?.[0]?.material as StandardMaterial | undefined;
            if (!material) continue;
            const emissive = material.emissive;
            // An emissive part (the nav lights) is its emissive color, not its near-black base
            const lit = emissive && emissive.r + emissive.g + emissive.b > 0.25;
            const c = lit ? emissive : material.diffuse;
            const factor = `#${channel(c.r)}${channel(c.g)}${channel(c.b)}`;
            swatches.set(part, !lit && material.diffuseMap ? (sampleTexture(material.diffuseMap) ?? factor) : factor);
        }
        setManifest({ materials, paths, swatches });
    };

    // ------------------------------------------------------------------------ state

    const [picked, setPicked] = useState<Part | null>(null);
    const [hovered, setHovered] = useState<Part | null>(null);
    const [explodeAll, setExplodeAllState] = useState(false);
    /** What the details panel shows: a part, or the hint when nothing is picked or previewed. */
    const [detail, setDetail] = useState<{ part: Part | null; preview: boolean }>({ part: null, preview: false });
    /** The position override of each part that is away from home. */
    const [positions, setPositions] = useState(new Map<Part, Triple>());

    /**
     * Fills the details panel from a part, or shows the hint when nothing is picked or
     * previewed.
     */
    const describe = (part: Part | null, preview = false) => setDetail({ part, preview });

    // ------------------------------------------------------------------------ explode

    const offset = useRef(new Map(PARTS.map((part) => [part, { x: 0, y: 0, z: 0 }]))).current;
    const exploded = useRef(
        new Map(
            PARTS.map((part) => {
                const [x, y, z] = part.explode;
                return [part, { x, y, z }];
            })
        )
    ).current;
    const frame = useRef(0);
    // The frame loop runs between renders and reads the state as of the last one.
    const latest = useRef({ picked, explodeAll });
    useLayoutEffect(() => {
        latest.current = { picked, explodeAll };
    });

    const tick = () => {
        frame.current = 0;
        let moving = false;
        const next = new Map<Part, Triple>();

        for (const part of PARTS) {
            const to = part === latest.current.picked || latest.current.explodeAll ? exploded.get(part)! : HOME;
            const at = offset.get(part)!;

            at.x += (to.x - at.x) * EASE;
            at.y += (to.y - at.y) * EASE;
            at.z += (to.z - at.z) * EASE;

            const remaining = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) + Math.abs(to.z - at.z);
            if (remaining > SETTLED) {
                // The original writes the position as text, to four places.
                next.set(part, [Number(at.x.toFixed(4)), Number(at.y.toFixed(4)), Number(at.z.toFixed(4))]);
                moving = true;
            } else if (to === HOME) {
                // Arrived home: drop the override so the asset's own transform is back in force
                at.x = at.y = at.z = 0;
            } else {
                Object.assign(at, to);
                next.set(part, [to.x, to.y, to.z]);
            }
        }

        // The original moves the parts in the frame; a state update by itself would reach them
        // some time after it.
        flushSync(() => setPositions(next));

        if (moving) {
            frame.current = requestAnimationFrame(tick);
        }
    };

    const animate = () => {
        if (!frame.current) {
            frame.current = requestAnimationFrame(tick);
        }
    };

    // The original calls animate() where it changes `picked` or `explodeAll`. Here the loop must
    // not start before the render that holds the new value, so it starts from that render.
    useEffect(() => {
        animate();
        return () => {
            cancelAnimationFrame(frame.current);
            frame.current = 0;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- animate() only starts the loop, which reads `latest`
    }, [picked, explodeAll]);

    /**
     * Picks a part, or clears the selection when passed `null`. The previous pick loses its
     * highlight and travels back to the assembled pose.
     */
    const pick = (part: Part | null) => {
        if (picked === part) {
            part = null; // clicking the picked part again puts it back
        }
        setPicked(part);
        // Picking moves geometry out from under the pointer (and un-picking moves it back), so
        // what we recorded about hover is no longer true and cannot be recovered - the pointer
        // only re-reports hover on its next move. Forget it rather than acting on a stale value,
        // which otherwise lights a part up after Esc when the pointer is nowhere near it.
        setHovered(null);
        describe(part);
    };

    /** Sends every part to its exploded pose at once, or brings the whole assembly back. */
    const setExplodeAll = (value: boolean) => setExplodeAllState(value);

    // ------------------------------------------------------------------------ wiring

    const reset = () => {
        setExplodeAll(false);
        pick(null);
    };

    const onKeyDown = useRef(reset);
    useLayoutEffect(() => {
        onKeyDown.current = reset;
    });
    useEffect(() => {
        if (!manifest) return;
        const listener = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onKeyDown.current();
            }
        };
        window.addEventListener('keydown', listener);
        return () => window.removeEventListener('keydown', listener);
    }, [manifest]);

    return (
        <>
            {/* Sky (lighting only - the drone reads against a plain backdrop) */}
            <Sky
                src={asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp')}
                encoding="rgbe"
                enabled={false}
                lighting
            />
            {/* Key light. The HDRI alone lights the metals nicely but leaves the dark plastics
                flat, so one directional light adds a shaping highlight and lets the props drop
                shadows onto the arms. A light emits along its entity's -Y. */}
            <Entity name="key-light" rotation={[48, -38, 0]}>
                <Light
                    type="directional"
                    color="#fff4e8"
                    intensity={0.85}
                    castShadows
                    shadowResolution={2048}
                    shadowDistance={1.5}
                    shadowType={SHADOW_PCSS_32F}
                    penumbraSize={0.08}
                    normalOffsetBias={0.02}
                />
            </Entity>
            {/* Camera: 0.72 m from the focus point at 28 degrees elevation */}
            <Entity name="camera" position={CAMERA_POSITION}>
                {/* No tone mapping here: cameraFrame below owns it. That also makes clearColor a
                    LINEAR value - the scene renders into an HDR target and is tone mapped on the
                    way out - so this deliberately dark hex is what arrives on screen as roughly
                    #1d1d23. */}
                <Camera fov={32} clearColor="#101011" />
                <Script
                    script={CameraControls}
                    enableFly={false}
                    enablePan={false}
                    focusPoint={FOCUS}
                    pitchRange={PITCH_RANGE}
                    zoomRange={ZOOM_RANGE}
                />
                <Script
                    script={CameraFrame}
                    rendering={RENDERING}
                    ssao={SSAO}
                    bloom={BLOOM}
                    grading={GRADING}
                    vignette={VIGNETTE}
                />
            </Entity>
            {/* Drone */}
            <Model name="drone" src={asset('models/camera-drone.glb')} onReady={onReady}>
                {PARTS.map((part) => (
                    <Node
                        key={part.name}
                        name={part.name}
                        ref={(entity) => {
                            if (entity) entities.set(part, entity);
                            else entities.delete(part);
                        }}
                        position={positions.get(part)}
                        // The hover tint is on the hovered part and nowhere else - never on the
                        // picked part, which shows its own material so the panel's material
                        // readout and swatch describe what you can see.
                        materialOverrides={part === hovered && part !== picked ? HOVER : undefined}
                        onPointerEnter={() => {
                            setHovered(part);
                            // Once something is picked the panel stays on it, so moving the
                            // pointer around does not flicker the readout
                            if (!picked) describe(part, true);
                        }}
                        onPointerLeave={() => {
                            if (hovered !== part) return;
                            setHovered(null);
                            if (!picked) describe(null);
                        }}
                        onClick={() => pick(part)}
                    />
                ))}
            </Model>
            {manifest && (
                <Panel
                    manifest={manifest}
                    detail={detail}
                    explodeAll={explodeAll}
                    // Reset tracks what is actually reversible, not what the panel happens to be
                    // showing - a hover preview has selected nothing
                    resettable={!!picked || explodeAll}
                    onExplode={() => setExplodeAll(!explodeAll)}
                    onReset={reset}
                />
            )}
        </>
    );
}

function Panel({
    manifest,
    detail,
    explodeAll,
    resettable,
    onExplode,
    onReset
}: {
    manifest: Manifest;
    detail: { part: Part | null; preview: boolean };
    explodeAll: boolean;
    resettable: boolean;
    onExplode: () => void;
    onReset: () => void;
}) {
    const { part, preview } = detail;
    const readout = useRef<HTMLDivElement>(null);

    // Re-trigger the entry animation, but not for hover previews - sweeping the pointer across
    // the model would otherwise flicker the panel
    useLayoutEffect(() => {
        const element = readout.current!;
        element.classList.remove('is-enter');
        if (!preview) {
            void element.offsetWidth;
            element.classList.add('is-enter');
        }
    }, [detail, preview]);

    // Ancestors of the bound node, as authored labels - the root has none, so it drops out
    const trail = part
        ? (manifest.paths.get(part.name) ?? '')
              .split('/')
              .slice(0, -1)
              .map((ancestor) => labels.get(ancestor))
              .filter(Boolean)
              .join(' › ')
        : '';

    return createPortal(
        <div className="pv-panel">
            <div className="pv-head">
                <span className="pv-title">Camera Drone</span>
            </div>
            <div className="pv-meta">
                {PARTS.length} parts &middot; {new Set(manifest.materials.values()).size} materials
            </div>
            <div
                ref={readout}
                className={`pv-part${preview ? ' is-preview' : ''}${part ? '' : ' is-idle'}`}
                aria-live="polite"
            >
                {part ? (
                    <>
                        <div className="pv-trail">{trail}</div>
                        <div className="pv-label">{part.label}</div>
                        <div className="pv-spec">{part.spec}</div>
                        <span className="pv-material">
                            <span
                                className="pv-swatch"
                                style={{ backgroundColor: manifest.swatches.get(part) ?? 'transparent' }}
                            />
                            <span className="pv-material-name">{manifest.materials.get(part.name) ?? 'unknown'}</span>
                        </span>
                    </>
                ) : (
                    <>
                        <p className="pv-hint">
                            Hover a part to highlight it. <b>Click</b> to pull it out of the assembly.
                        </p>
                        <p className="pv-hint pv-tip">
                            <kbd>Esc</kbd> puts everything back.
                        </p>
                    </>
                )}
            </div>
            <div className="pv-actions">
                <button type="button" className="pv-explode" aria-pressed={explodeAll} onClick={onExplode}>
                    {explodeAll ? 'Collapse' : 'Explode all'}
                </button>
                <button type="button" className="pv-reset" disabled={!resettable} onClick={onReset}>
                    Reset
                </button>
            </div>
        </div>,
        document.body
    );
}
