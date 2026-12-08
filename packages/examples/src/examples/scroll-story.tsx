// A port of the Web Components example scroll-story.html, with its stylesheet
// (css/scroll-story.css) and its page module (js/scroll-story.mjs).
//
// The page module works through the page's <pc-*> elements, and every one of them is a way to an
// engine object, which is what the port holds instead:
//
// - `pc-script-instance.script`, `pc-entity.entity`, `pc-model.entity` and `pc-sound.component`
//   are the script, the entity and the sound component themselves;
// - `pc-light.intensity` is the light component's, `pc-material.emissiveIntensity` the material's
//   (followed by `update()`, as the element does) and `pc-sky.intensity` the scene's
//   `skyboxIntensity`;
// - `pc-sound-slot.asset = id` loads the asset of that id and gives it to the engine slot.
import { Application, Entity } from '@playcanvas/react';
import { Anim, Camera, Light, Render, Script, Sound, SoundSlot } from '@playcanvas/react/components';
import { useApp, useAudio, useModel, useTexture } from '@playcanvas/react/hooks';
import {
    Asset,
    BLEND_ADDITIVE,
    BLEND_NORMAL,
    Color,
    DEVICETYPE_WEBGL2,
    DEVICETYPE_WEBGPU,
    LIGHTSHAPE_RECT,
    Vec2,
    Vec3,
    math
} from 'playcanvas';
import type { Entity as PcEntity, GraphNode, LightComponent, RenderComponent, StandardMaterial } from 'playcanvas';
import { BlurredPlanarReflection } from 'playcanvas/scripts/esm/blurred-planar-reflection.mjs';
import { Bloom, CameraFrame, Dof, Grading, Rendering, Vignette } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Model } from '../lib/Model.tsx';
import { Node } from '../lib/Node.tsx';
import { PACKED, Sky } from '../lib/Sky.tsx';
import { Wasm } from '../lib/Wasm.tsx';
import { AimLight, CameraRail, ClipScrubber, GroundLayer, Shot } from '../scripts/scroll-story.mjs';

import './scroll-story.css';

/**
 * The original is a document of its own that scrolls. The page every example is served on
 * (src/style.css) is made for scenes that fill the window and stay put, so this hands back what
 * the browser gives the original by default. It also lets the canvas out of the page's stacking
 * context, to sit behind the story as the original's CSS expects.
 */
const FRAME = `
html, body, #root { height: auto; }
body { overflow: visible; background-color: transparent; }
.example { position: static; }
`;

/**
 * `.stage` in the stylesheet sizes the original's <pc-app>, and here the canvas carries the
 * class. <Application> gives its canvas a width and height of 100% unless told otherwise, which
 * would stand in front of the stylesheet's.
 */
const STAGE_STYLE = {};

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> asks for
// WebGL 2 alone unless told.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const LOCI = asset('models/loci-one.glb');
const STUDIO = asset('skies/loci-studio-1k.rgbe.webp');
const SKY_INTENSITY = 1.35;

// The original gives cameraFrame a few values in each of its groups and the rest keep their
// defaults. <Script> assigns a prop whole, so each group here is the script's own with the
// original's values set on it.
const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'neutral',
    samples: 4,
    sceneColorMap: true,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.03, blurLevel: 12 });
const VIGNETTE = Object.assign(new Vignette(), {
    enabled: true,
    intensity: 0.45,
    inner: 0.4,
    outer: 1.15,
    curvature: 0.6
});
const GRADING = Object.assign(new Grading(), { enabled: true, contrast: 1.04, saturation: 1 });
const DOF = Object.assign(new Dof(), {
    enabled: true,
    highQuality: true,
    nearBlur: true,
    focusDistance: 0.45,
    focusRange: 0.05,
    blurRadius: 2,
    blurRings: 4,
    blurRingPoints: 5
});

type Triple = [number, number, number];

// Where the camera starts. A constant, because <Entity> applies its position again whenever it is
// given a new array, and cameraRail has moved it by then.
const CAMERA_POSITION: Triple = [0.2, 0.12, 0.42];

/**
 * Shots. Each is where the camera stands, what it looks at, where on screen that sits (offset,
 * so the subject keeps clear of the copy beside it) and the lens. The page's sections name them,
 * in the order the story reaches them; on a tall screen cameraRail backs off and lifts the
 * subject above the copy. One `<pc-entity id>` with a `shot` script each in the original.
 */
const SHOTS: { id: string; position: Triple; target: Vec3; offset: Vec2; fov: number; blur: number }[] = [
    {
        id: 'shot-hero',
        position: [-0.2135, 0.1347, 0.3668],
        target: new Vec3(-0.004, 0.038, 0.004),
        offset: new Vec2(0.32, -0.04),
        fov: 24,
        blur: 2.2
    },
    {
        id: 'shot-design',
        position: [-0.2989, 0.1627, 0.1409],
        target: new Vec3(-0.01, 0.052, 0),
        offset: new Vec2(-0.32, -0.02),
        fov: 24,
        blur: 2.6
    },
    {
        id: 'shot-dial',
        position: [-0.1135, 0.1597, 0.0971],
        target: new Vec3(-0.036, 0.078, -0.002),
        offset: new Vec2(-0.3, -0.06),
        fov: 22,
        blur: 5
    },
    {
        id: 'shot-top',
        position: [0.0192, 0.3338, 0.1467],
        target: new Vec3(-0.012, 0.074, 0),
        offset: new Vec2(-0.32, 0.02),
        fov: 24,
        blur: 3
    },
    {
        id: 'shot-glass-wide',
        position: [0.1679, 0.0478, 0.3479],
        target: new Vec3(-0.012, 0.03, 0.06),
        offset: new Vec2(0.3, -0.02),
        fov: 24,
        blur: 2.5
    },
    {
        id: 'shot-glass-row',
        position: [0.2785, 0.0387, 0.8102],
        target: new Vec3(-0.012, 0.032, 0.24),
        offset: new Vec2(0.32, 0),
        fov: 24,
        blur: 1.8
    },
    {
        id: 'shot-glass-macro',
        position: [0.123, 0.0357, 0.4708],
        target: new Vec3(-0.012, 0.032, 0.31),
        offset: new Vec2(0.3, 0),
        fov: 22,
        blur: 5.5
    },
    {
        id: 'shot-lens',
        position: [0.2022, 0.0962, 0.3448],
        target: new Vec3(-0.012, 0.032, 0.05),
        offset: new Vec2(-0.32, -0.02),
        fov: 22,
        blur: 3
    },
    {
        id: 'shot-lens-front',
        position: [-0.012, 0.0315, 0.268],
        target: new Vec3(-0.012, 0.0315, 0.058),
        offset: new Vec2(-0.3, 0),
        fov: 18,
        blur: 2
    },
    {
        id: 'shot-iris',
        position: [-0.012, 0.0315, 0.085],
        target: new Vec3(-0.012, 0.0315, 0.04),
        offset: new Vec2(0, 0),
        fov: 30,
        blur: 1
    },
    {
        id: 'shot-yours',
        position: [0.2344, 0.1295, 0.365],
        target: new Vec3(0, 0.038, 0.004),
        offset: new Vec2(0.32, -0.04),
        fov: 24,
        blur: 2.2
    },
    {
        id: 'shot-yours-end',
        position: [0.4033, 0.1895, 0.252],
        target: new Vec3(0, 0.035, 0),
        offset: new Vec2(0.32, 0),
        fov: 24,
        blur: 2.4
    }
];

// The studio's lights: where each stands and its size. Constants, because <Entity> applies its
// position, rotation and scale again whenever it is given a new array, which would undo the turn
// aimLight has given the light.
const KEY = { position: [-0.34, 0.42, 0.3], scale: [0.55, 1, 0.38] } satisfies Record<string, Triple>;
const FILL = { position: [0.46, 0.18, 0.32], scale: [0.7, 1, 0.5] } satisfies Record<string, Triple>;
const SOFTBOX = { position: [-0.58, 0.46, -0.72], rotation: [0, 38, 0], scale: [0.14, 1, 0.9] } satisfies Record<
    string,
    Triple
>;
const BAR_RIGHT = { position: [0.62, 0.5, -0.62], scale: [0.024, 1, 1] } satisfies Record<string, Triple>;
const TOP_STRIP = { position: [0, 0.4, 0.12], scale: [0.62, 1, 0.04] } satisfies Record<string, Triple>;
const FLOOR_SCALE: Triple = [8, 1, 8];

/** What the studio's lights are turned to face: the camera body, and for the top strip its top plate. */
const AIM_BODY = new Vec3(0, 0.04, 0);
const AIM_TOP = new Vec3(0, 0.06, 0);
const FADE_COLOR = new Color().fromString('#000000');

const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// --- the page's iris --------------------------------------------------------------------------

// The model's iris, to the same numbers: blade radii and pin placement from the generator, scaled
// so wide open the opening clears the screen's corners. Closed is the angle the generator solved
// for - where the nine blades leave no gap.
const IRIS = { open: 0.0125, outer: 0.0165, pivot: 0.015, span: 44, pin: 42, extra: 2, closed: 51 };

/** The blades the original's script builds in the page's iris: each one's outline and its pin. */
const BLADES: { d: string; px: string; py: string }[] = [];
{
    const scale = 1.02 / IRIS.open;
    const rad = Math.PI / 180;
    const point = (r: number, a: number) =>
        `${(r * scale * Math.cos(a)).toFixed(4)} ${(-r * scale * Math.sin(a)).toFixed(4)}`;
    for (let k = 8; k >= 0; k--) {
        const alpha = (2 * Math.PI * k) / 9;
        const inner = [];
        const outer = [];
        for (let j = 0; j <= 24; j++) {
            inner.push(point(IRIS.open, alpha + IRIS.span * rad * ((2 * j) / 24 - 1)));
            outer.push(point(IRIS.outer * 1.12, alpha + (IRIS.span + IRIS.extra) * rad * (1 - (2 * j) / 24)));
        }
        const pivot = point(IRIS.pivot, alpha + IRIS.pin * rad).split(' ');
        BLADES.push({ d: `M${inner.join('L')}L${outer.join('L')}Z`, px: pivot[0], py: pivot[1] });
    }
}

// --- finishes -------------------------------------------------------------------------------------

// The finish is the body's aluminum: its anodized color, and the chamfers' cut metal under it
const FINISHES: Record<string, { body: string; chamfer: string }> = {
    graphite: { body: '#4a4b4f', chamfer: '#e9e9ec' },
    silver: { body: '#c9cacd', chamfer: '#f4f4f6' },
    sand: { body: '#b59a77', chamfer: '#f3e2c6' }
};

type Finish = { body: Color; chamfer: Color };

const FLICKER = [0, 1, 0.08, 0.7, 0.15, 1];

/** What the page's script needs of the scene, once all of it is there. */
interface Stage {
    /** The scene's entities, by the `name` or `id` the original's script finds their elements by. */
    entities: Map<string, PcEntity>;
    /** `#loci-model`'s entity. */
    model: PcEntity;
    /** The `<pc-material>`s the script dims: `#softbox` and `#light-bar`. */
    softboxFace: StandardMaterial;
    lightBar: StandardMaterial;
    /** `#snd-ambience`: registered, and not loaded until sound is first turned on. */
    ambience: Asset;
}

/** A level the script reads and writes on an element: a light's, a material's, the sky's. */
interface Level {
    value: number;
}

const lightLevel = (light: LightComponent): Level => ({
    get value() {
        return light.intensity;
    },
    set value(value) {
        light.intensity = value;
    }
});

const emissiveLevel = (material: StandardMaterial): Level => ({
    get value() {
        return material.emissiveIntensity;
    },
    set value(value) {
        material.emissiveIntensity = value;
        material.update();
    }
});

export default function ScrollStory() {
    return (
        // The stage. It is fixed behind the page and never scrolls: the page scrolls over it, and
        // the page's script turns the scroll position into the camera's place along its shots and
        // the time of the model's one animation clip. Every pixel goes through refraction, depth
        // of field and six area lights, so the pixel ratio is capped at 2 - a 3x phone would pay
        // more than twice as much for pixels it cannot show.
        <Application className="stage" style={STAGE_STYLE} maxPixelRatio={2} deviceTypes={DEVICE_TYPES}>
            {/* The model's geometry is Draco compressed */}
            <Wasm modules={['DracoDecoderModule']}>
                <Page />
            </Wasm>
        </Application>
    );
}

/**
 * `<pc-app area-light-luts>` with its `<pc-asset>`: loads the lookup tables, hands them to the
 * engine and switches area lights on in the clustered lighting that spot lights use.
 *
 * Library gaps: `<Application>` has no prop for either, and `useAsset` refuses the `json` type,
 * so this loads the file and applies it through the app. Returns whether the tables are in.
 */
function useAreaLightLuts(src: string): boolean {
    const app = useApp();
    const [applied, setApplied] = useState(false);
    useEffect(() => {
        let alive = true;
        app.assets.loadFromUrl(src, 'json', (_err, luts) => {
            if (!alive || !luts) return;
            const file = luts.resource as { LTC_MAT_1: number[]; LTC_MAT_2: number[] };
            app.setAreaLightLuts(file.LTC_MAT_1, file.LTC_MAT_2);
            app.scene.lighting.areaLightsEnabled = true;
            setApplied(true);
        });
        return () => {
            alive = false;
        };
    }, [app, src]);
    return applied;
}

/**
 * `<pc-asset lazy>`: an asset the app knows of and has not loaded. It loads when something first
 * uses it, which here is the page's script giving it to a sound slot.
 *
 * Library gap: `useAsset` and the hooks on top of it load as soon as they are called, with no way
 * to hold the load back. So the asset is made and registered through the engine.
 */
function useLazyAsset(name: string, type: 'audio', src: string): Asset {
    const app = useApp();
    const lazy = useMemo(() => {
        const made = new Asset(name, type, { url: src });
        made.preload = false;
        return made;
    }, [name, type, src]);
    useEffect(() => {
        app.assets.add(lazy);
        return () => {
            // <Application> may already have destroyed the app on unmount.
            if (!app.assets) return;
            app.assets.remove(lazy);
            lazy.unload();
        };
    }, [app, lazy]);
    return lazy;
}

/**
 * The scene. It takes no state from the page and is built in one go, so it is never rendered
 * again once the page's script has started: a render would put the JSX's values back over what
 * the script has set, the lights' intensities above all.
 */
const Scene = memo(function Scene({ onReady }: { onReady: (stage: Stage) => void }) {
    const luts = useAreaLightLuts(asset('json/area-light-luts.json'));
    // Loci One: body, controls, lens, twelve glass elements and iris, authored in Blender with
    // the glTF material extensions the engine renders - transmission, volume, IOR, dispersion and
    // iridescence for the glass, anisotropy for the turned metal, clearcoat, sheen and specular -
    // and a single 12 second clip, "story", that the scroll scrubs
    const { asset: loci } = useModel(LOCI);
    // Image-based lighting: black, with a few soft reflection cards for the metal to show -
    // authored by utils/scroll-story/studio.py, 184 KB
    const { asset: studio } = useTexture(STUDIO, PACKED.rgbe);

    // Sound, generated with ElevenLabs (credits in assets/sounds/loci.txt). The ambient bed is the
    // one large file, so it is lazy: it loads when sound is first turned on.
    const ambience = useLazyAsset('snd-ambience', 'audio', asset('sounds/loci-ambience.mp3'));
    const { asset: servo } = useAudio(asset('sounds/loci-servo.mp3'));
    const { asset: blades } = useAudio(asset('sounds/loci-blades.mp3'));
    const { asset: dial } = useAudio(asset('sounds/loci-dial.mp3'));
    const { asset: shutter } = useAudio(asset('sounds/loci-shutter.mp3'));
    const { asset: whoosh } = useAudio(asset('sounds/loci-whoosh.mp3'));
    const { asset: tick } = useAudio(asset('sounds/loci-tick.mp3'));

    // The floor's decals, made by utils/scroll-story/floor.py from the camera's footprint
    const { asset: contactShadowMap } = useTexture(asset('textures/loci-contact-shadow.webp'));
    const { asset: lightPoolMap } = useTexture(asset('textures/loci-light-pool.webp'));

    // The floor's surface, under the camera: replaced by the planar reflection
    const floor = useMaterial({ diffuse: '#000000' });
    // On top of it, a soft pool of light the camera stands in, and its contact shadow
    const lightPool = useMaterial({
        diffuse: '#000000',
        emissive: '#fff4ea',
        emissiveMap: lightPoolMap,
        emissiveIntensity: 0.12,
        blendType: BLEND_ADDITIVE,
        depthWrite: false,
        useLighting: false
    });
    const contactShadow = useMaterial({
        diffuse: '#000000',
        opacityMap: contactShadowMap,
        opacityMapChannel: 'a',
        blendType: BLEND_NORMAL,
        depthWrite: false,
        useLighting: false
    });
    // The practical lights' faces: pure emission, the bar bright enough to bloom, the soft box an
    // even strip
    const lightBar = useMaterial({ emissive: '#f4f6ff', emissiveIntensity: 5, useLighting: false });
    const softbox = useMaterial({ emissive: '#f4f6ff', emissiveIntensity: 1.4, useLighting: false });

    const [entities] = useState(() => new Map<string, PcEntity>());
    const named = (name: string) => (entity: PcEntity | null) => {
        if (entity) entities.set(name, entity);
        else entities.delete(name);
    };

    // The original's <pc-asset>s are loaded before its scene is built. Here the scene waits for
    // them too, so that it is built in one go.
    const loaded =
        luts &&
        loci &&
        studio &&
        servo &&
        blades &&
        dial &&
        shutter &&
        whoosh &&
        tick &&
        contactShadowMap &&
        lightPoolMap;
    if (!loaded) return null;

    return (
        <>
            {/* The studio for reflections only: the frame is a black void lit by area lights */}
            <Sky src={STUDIO} encoding="rgbe" enabled={false} lighting intensity={SKY_INTENSITY} />

            {/* Camera. cameraRail moves it; cameraFrame grades it, blooms the highlights, grabs
                the scene behind the glass for refraction, and racks focus shot to shot. */}
            <Entity name="camera" position={CAMERA_POSITION} ref={named('camera')}>
                <Camera fov={24} nearClip={0.005} farClip={12} clearColor="#000000" />
                <Script
                    script={CameraFrame}
                    rendering={RENDERING}
                    bloom={BLOOM}
                    vignette={VIGNETTE}
                    grading={GRADING}
                    dof={DOF}
                />
                <Script script={CameraRail} />
            </Entity>

            {SHOTS.map(({ id, position, target, offset, fov, blur }) => (
                <Entity key={id} position={position} ref={named(id)}>
                    <Script script={Shot} target={target} offset={offset} fov={fov} blur={blur} />
                </Entity>
            ))}

            {/* Loci One. Its animation never plays: clipScrubber holds it at the time the scroll
                position gives. The strip light that sweeps the top plate rides the model's own
                animated "sweep-rig" node, so it is scrubbed with everything else. */}
            <Model
                src={LOCI}
                onReady={(model) => onReady({ entities, model, softboxFace: softbox, lightBar, ambience })}
            >
                <Anim asset={loci} activate={false} />
                <Script script={ClipScrubber} />
                <Node name="sweep-rig">
                    <Entity scale={[0.024, 1, 0.5]}>
                        <Light
                            type="spot"
                            shape={LIGHTSHAPE_RECT}
                            color="#fff4ea"
                            intensity={8}
                            range={1.2}
                            innerConeAngle={50}
                            outerConeAngle={85}
                        />
                    </Entity>
                </Node>
            </Model>

            {/* The studio. Rect area lights are soft boxes and strip lights: each light's entity
                scale is its size, and aimLight turns it to face the camera body. */}
            <Entity name="key" position={KEY.position} scale={KEY.scale} ref={named('key')}>
                <Light
                    type="spot"
                    shape={LIGHTSHAPE_RECT}
                    color="#fff7f0"
                    intensity={3.4}
                    range={3}
                    innerConeAngle={55}
                    outerConeAngle={88}
                />
                <Script script={AimLight} target={AIM_BODY} />
            </Entity>
            <Entity name="fill" position={FILL.position} scale={FILL.scale} ref={named('fill')}>
                <Light
                    type="spot"
                    shape={LIGHTSHAPE_RECT}
                    color="#fff6ee"
                    intensity={0.6}
                    range={3}
                    innerConeAngle={55}
                    outerConeAngle={88}
                />
                <Script script={AimLight} target={AIM_BODY} />
            </Entity>

            {/* Practical lights standing behind the camera, which you see as well as feel: a tall
                strip soft box at the back left - the bright band the glass elements are seen
                against, and bend - and a light bar at the back right. Each is something to look
                at and, at the same place, an area light the same size. */}
            <Entity name="softbox" position={SOFTBOX.position} rotation={SOFTBOX.rotation} ref={named('softbox')}>
                <Entity rotation={[90, 0, 0]} scale={SOFTBOX.scale}>
                    <Render type="plane" material={softbox} />
                </Entity>
                <Entity scale={SOFTBOX.scale}>
                    <Light
                        type="spot"
                        shape={LIGHTSHAPE_RECT}
                        color="#f4f6ff"
                        intensity={8}
                        range={3}
                        innerConeAngle={55}
                        outerConeAngle={88}
                    />
                    <Script script={AimLight} target={AIM_BODY} />
                </Entity>
            </Entity>
            <Entity name="bar-right" position={BAR_RIGHT.position} ref={named('bar-right')}>
                <Entity scale={[0.024, 1, 0.024]}>
                    <Render type="box" material={lightBar} />
                </Entity>
                <Entity scale={BAR_RIGHT.scale}>
                    <Light
                        type="spot"
                        shape={LIGHTSHAPE_RECT}
                        color="#f2f5ff"
                        intensity={7}
                        range={3}
                        innerConeAngle={55}
                        outerConeAngle={88}
                    />
                    <Script script={AimLight} target={AIM_BODY} />
                </Entity>
            </Entity>
            <Entity name="top-strip" position={TOP_STRIP.position} scale={TOP_STRIP.scale} ref={named('top-strip')}>
                <Light
                    type="spot"
                    shape={LIGHTSHAPE_RECT}
                    color="#ffffff"
                    intensity={5}
                    range={3}
                    innerConeAngle={55}
                    outerConeAngle={88}
                />
                <Script script={AimLight} target={AIM_TOP} />
            </Entity>

            {/* The page's sound, not placed in the scene. The loops run silent and the page's
                script turns them up as the lens moves - the servo with the elements, the blade
                rustle with the iris - so they follow the scroll; the one-shots fire at the dials'
                detents, the shutter and chapter changes. */}
            <Entity name="sound" ref={named('sound')}>
                <Sound positional={false}>
                    <SoundSlot name="ambience" loop volume={0.45} />
                    <SoundSlot name="servo" asset={servo} loop volume={0} />
                    <SoundSlot name="blades" asset={blades} loop volume={0} />
                    <SoundSlot name="dial" asset={dial} overlap volume={0.42} />
                    <SoundSlot name="shutter" asset={shutter} volume={0.7} />
                    <SoundSlot name="whoosh" asset={whoosh} overlap volume={0.22} />
                    <SoundSlot name="tick" asset={tick} overlap volume={0.16} />
                </Sound>
            </Entity>

            {/* Decals just above the floor: the pool of light, then the contact shadow */}
            <Entity name="light-pool" position={[0, 0.0004, 0.03]} scale={[1.2, 1, 1.2]}>
                <Render type="plane" material={lightPool} castShadows={false} receiveShadows={false} />
            </Entity>
            <Entity name="contact-shadow" position={[0, 0.0008, 0]} scale={[0.4, 1, 0.24]}>
                <Render type="plane" material={contactShadow} castShadows={false} receiveShadows={false} />
            </Entity>

            <Floor material={floor} entities={entities} />
        </>
    );
});

/**
 * The floor: a dark mirror, on a layer of its own so the reflection's camera can leave it out of
 * what it mirrors.
 *
 * Both of its scripts are given the camera (`entity:camera` in the original), and a script wants
 * the engine entity itself, which is only there once the scene has mounted. So they are added in
 * a render of their own, which is this component's alone: groundLayer moves the render component
 * to its layer and the reflection swaps its material, and a later render would put both back.
 */
function Floor({ material, entities }: { material: StandardMaterial; entities: Map<string, PcEntity> }) {
    const [camera, setCamera] = useState<PcEntity | null>(null);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the camera's entity is only there to find once the scene has mounted, in an effect
        setCamera(entities.get('camera') ?? null);
    }, [entities]);

    return (
        <Entity name="floor" scale={FLOOR_SCALE}>
            <Render type="plane" material={material} />
            {camera && (
                <>
                    <Script script={GroundLayer} camera={camera} />
                    <Script
                        script={BlurredPlanarReflection}
                        mainCamera={camera}
                        resolution={0.5}
                        blurAmount={0.7}
                        intensity={0.42}
                        fadeStrength={1.6}
                        angleFade={0.35}
                        heightRange={0.25}
                        fadeColor={FADE_COLOR}
                    />
                </>
            )}
        </Entity>
    );
}

/**
 * The page, and its script: the scroll position is the timeline.
 *
 * The page's beats - the elements with data-shot - are its keyframes, each reached when it
 * crosses the middle of the screen. Between two beats, the cameraRail script carries the camera
 * from one shot to the next and settles it there, clipScrubber holds the model's clip at a time
 * between the beats' data-time, the page's own iris closes or opens by their data-veil, and the
 * back soft box comes up or down by their data-softbox. A beat can name a different shot for tall
 * screens with data-shot-portrait, though the rail already reframes every shot for them.
 *
 * Scrolling is never taken over. The stage follows a smoothed copy of the scroll position, so
 * the camera eases after the page rather than jumping with it, and with reduced motion it cuts
 * from shot to shot instead of flying between them.
 */
function Page() {
    const app = useApp();

    // The scene, once it is whole: the original's script waits for it with `whenReady`
    const [stage, setStage] = useState<Stage | null>(null);
    // What the original's script writes into the page as classes and attributes is state here,
    // drawn as JSX below: the chapter at the middle of the screen, and whether sound is on
    const [active, setActive] = useState<string | null>(null);
    const [soundOn, setSoundOn] = useState(false);

    const veil = useRef<SVGSVGElement>(null);
    const toggle = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!stage) return;
        const { entities, model } = stage;

        const root = document.documentElement;
        // `.stage`: the original's <pc-app>, and here the canvas
        const stageElement = app.graphicsDevice.canvas;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
        const portrait = window.matchMedia('(max-aspect-ratio: 4/5)');
        // Every listener the script adds to the page is taken off again with this
        const wired = new AbortController();
        const { signal } = wired;

        // --- the timeline, read off the page ------------------------------------------------------

        const beats = [...document.querySelectorAll<HTMLElement>('[data-shot]')].map((el) => ({
            el,
            shot: el.dataset.shot!,
            shotPortrait: el.dataset.shotPortrait ?? el.dataset.shot!,
            time: Number(el.dataset.time ?? 0),
            veil: Number(el.dataset.veil ?? 0),
            softbox: Number(el.dataset.softbox ?? 0),
            y: 0
        }));

        /** Puts each beat at the scroll position where it crosses the middle of the screen. */
        const measure = () => {
            // the stage is sized to the large viewport, so a phone's URL bar coming and going does
            // not move the beats
            const middle = stageElement.clientHeight / 2;
            const max = Math.max(root.scrollHeight - window.innerHeight, 1);
            let previous = -Infinity;
            for (const beat of beats) {
                const top = beat.el.getBoundingClientRect().top + window.scrollY;
                // strictly increasing, so no span of the timeline is ever empty
                beat.y = Math.max(math.clamp(top - middle, 0, max), previous + 1);
                previous = beat.y;
            }
        };

        /**
         * Finds the span of the timeline a scroll position falls in: the span's first beat, and
         * how far along the span y is.
         */
        const locate = (y: number): { i: number; u: number } => {
            const last = beats.length - 1;
            if (last < 1 || y <= beats[0].y) {
                return { i: 0, u: 0 };
            }
            if (y >= beats[last].y) {
                return { i: last - 1, u: 1 };
            }
            let i = 0;
            while (i < last - 1 && y >= beats[i + 1].y) {
                i++;
            }
            return { i, u: (y - beats[i].y) / (beats[i + 1].y - beats[i].y) };
        };

        // --- the page's iris ----------------------------------------------------------------------

        const veilSvg = veil.current!;
        const blades = BLADES.map(({ px, py }, k) => ({ path: veilSvg.children[k], px, py }));

        let veilShown = -1;
        const showVeil = (veil: number) => {
            const v = Math.round(veil * 1000) / 1000;
            if (v === veilShown) {
                return;
            }
            veilShown = v;
            veilSvg.style.visibility = v <= 0 ? 'hidden' : 'visible';
            // the blades turn clockwise as seen from the front, the same way as the lens's
            for (const blade of blades) {
                blade.path.setAttribute('transform', `rotate(${(IRIS.closed * v).toFixed(3)} ${blade.px} ${blade.py})`);
            }
        };

        // --- the stage ----------------------------------------------------------------------------

        const camera = entities.get('camera')!;
        const rail = camera.script!.get('cameraRail') as CameraRail;
        const scrubber = model.script!.get('clipScrubber') as ClipScrubber;

        const assignShots = () => {
            rail.shots = beats.map((b) => entities.get(portrait.matches ? b.shotPortrait : b.shot)!);
        };
        assignShots();
        portrait.addEventListener('change', assignShots, { signal });

        measure();
        const resized = new ResizeObserver(measure);
        resized.observe(document.body);
        window.addEventListener('resize', measure, { signal });

        // The back soft box is a lighting cue: it comes up for the glass and goes down again, its
        // face and its light together, from the levels the markup gives them. The same cue is the
        // glass's: coated, the lens is dark to look into - what the aperture chapter needs - and
        // with the soft box up the loose elements reflect like bare glass in a studio, which is
        // how they read.
        const softboxFace = emissiveLevel(stage.softboxFace);
        const softboxLight = lightLevel(entities.get('softbox')!.findComponent('light') as LightComponent);
        const softboxLevels = { face: softboxFace.value, light: softboxLight.value };
        let glass: { material: StandardMaterial; coated: number }[] | null = null;
        let softboxShown = -1;
        const cueSoftbox = (level: number) => {
            const v = Math.round(level * 200) / 200;
            if (v === softboxShown || !glass) {
                return;
            }
            softboxShown = v;
            softboxFace.value = softboxLevels.face * v;
            softboxLight.value = softboxLevels.light * v;
            for (const { material, coated } of glass) {
                material.specularityFactor = math.lerp(coated, 1, v);
                material.update();
            }
        };

        let shownScroll = window.scrollY;
        let clipTime = 0;

        const onFrameUpdate = (ms: number) => {
            const dt = Math.min(ms / 1000, 0.1);
            const target = window.scrollY;
            if (reducedMotion.matches) {
                shownScroll = target;
            } else {
                shownScroll += (target - shownScroll) * (1 - Math.exp(-dt * 7));
                if (Math.abs(target - shownScroll) < 0.1) {
                    shownScroll = target;
                }
            }
            const { i, u } = locate(shownScroll);
            const next = beats[Math.min(i + 1, beats.length - 1)];
            rail.position = reducedMotion.matches ? i + Math.round(u) : i + u;
            clipTime = math.lerp(beats[i].time, next.time, u);
            scrubber.time = clipTime;
            showVeil(math.lerp(beats[i].veil, next.veil, smoothstep(u)));
            cueSoftbox(math.lerp(beats[i].softbox, next.softbox, smoothstep(u)));
        };
        app.on('frameupdate', onFrameUpdate);

        // --- labels on the glass ------------------------------------------------------------------

        const callouts = [...document.querySelectorAll<HTMLElement>('.callout')].map((el) => {
            const [from, to] = el.dataset.time!.split(' ').map(Number);
            return { el, name: el.dataset.anchor!, from, to, node: null as GraphNode | null, shown: -1 };
        });
        const screen = new Vec3();

        /**
         * How far a point on screen (CSS pixels) is inside the part of the frame a label may use:
         * clear of the edges, and on wide screens out of the half the copy is in. 0 outside,
         * rising to 1 a little way in.
         */
        const labelRoom = (x: number, y: number) => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            let room = Math.min(
                smoothstep((x - 24) / 40),
                smoothstep((w - 24 - x) / 40),
                smoothstep((y - 120) / 40),
                smoothstep((h - 40 - y) / 40)
            );
            if (w > 760) {
                const side = root.dataset.side;
                room = Math.min(
                    room,
                    side === 'right' ? smoothstep((w * 0.56 - x) / 60) : smoothstep((x - w * 0.44) / 60)
                );
            }
            return room;
        };

        const placeCallouts = () => {
            for (const c of callouts) {
                c.node ??= model.findByName(c.name);
                let fade = c.node
                    ? Math.min(smoothstep((clipTime - c.from) / 0.3), smoothstep((c.to - clipTime) / 0.3))
                    : 0;
                if (c.node && fade > 0) {
                    camera.camera!.worldToScreen(c.node.getPosition(), screen);
                    fade *= screen.z > 0 ? labelRoom(screen.x, screen.y) : 0;
                    c.el.style.transform = `translate(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px)`;
                    // near the right edge, the label hangs to the left of its leader
                    c.el.classList.toggle('flip', screen.x > window.innerWidth - 240);
                }
                const o = Math.round(fade * 100) / 100;
                if (o !== c.shown) {
                    c.shown = o;
                    c.el.style.setProperty('--o', String(o));
                }
            }
        };

        // --- chapters -----------------------------------------------------------------------------

        const chapters = [...document.querySelectorAll<HTMLElement>('.chapter')];
        let activeId: string | null = null;

        const markChapter = () => {
            const middle = window.innerHeight / 2;
            const current = chapters.find((c) => {
                const r = c.getBoundingClientRect();
                return r.top <= middle && r.bottom > middle;
            });
            const id = current?.id ?? null;
            if (id === activeId) {
                return;
            }
            if (activeId !== null && id !== null) {
                play('whoosh', 0.9 + Math.random() * 0.15);
            }
            activeId = id;
            // the shade darkens the side of the frame the copy is on - the hero's is the left
            root.dataset.side = current?.dataset.side ?? 'left';
            // The chapter, its link in the masthead and its place on the rail take `is-active`
            // from this
            setActive(id);
        };

        // --- finishes -----------------------------------------------------------------------------

        let finishMaterials: { body: StandardMaterial[]; chamfer: StandardMaterial[] } | null = null;
        const finish: { from: Finish | null; to: Finish | null; t: number } = { from: null, to: null, t: 1 };

        const materialsNamed = (name: string) => {
            const found = new Set<StandardMaterial>();
            for (const render of model.findComponents('render') as RenderComponent[]) {
                for (const mi of render.meshInstances) {
                    if (mi.material?.name === name) {
                        found.add(mi.material as StandardMaterial);
                    }
                }
            }
            return [...found];
        };

        const blendFinish = (dt: number) => {
            if (finish.t >= 1 || !finishMaterials) {
                return;
            }
            finish.t = Math.min(1, finish.t + dt / 0.8);
            const e = smoothstep(finish.t);
            for (const [key, materials] of Object.entries(finishMaterials) as [keyof Finish, StandardMaterial[]][]) {
                const color = new Color().lerp(finish.from![key], finish.to![key], e);
                for (const m of materials) {
                    m.diffuse.copy(color);
                    m.update();
                }
            }
        };

        const toColors = (name: string): Finish => ({
            body: new Color().fromString(FINISHES[name].body),
            chamfer: new Color().fromString(FINISHES[name].chamfer)
        });

        for (const input of document.querySelectorAll<HTMLInputElement>('input[name="finish"]')) {
            input.addEventListener(
                'change',
                () => {
                    if (!finishMaterials) {
                        return;
                    }
                    const current = finishMaterials.body[0].diffuse;
                    finish.from = { body: current.clone(), chamfer: finishMaterials.chamfer[0].diffuse.clone() };
                    finish.to = toColors(input.value);
                    finish.t = 0;
                },
                { signal }
            );
        }

        // --- sound --------------------------------------------------------------------------------

        // Off until asked for. The first time it is turned on, the ambient bed's lazy asset is
        // assigned, which loads it - listen() starts it once it has - and the two loops start,
        // silent: their levels follow the lens from then on.
        const soundToggle = toggle.current!;
        const sound = entities.get('sound')!.sound!;
        const soundSystem = app.systems.sound!;
        const ambience = sound.slot('ambience')!;
        let soundOn = false;
        let ambienceStarted = false;
        soundSystem.volume = 0;

        const play = (name: string, pitch = 1) => {
            if (soundOn) {
                const instance = sound.play(name);
                if (instance) {
                    instance.pitch = pitch;
                }
            }
        };

        soundToggle.addEventListener(
            'click',
            () => {
                soundOn = !soundOn;
                // `aria-pressed` on the button is drawn from this
                setSoundOn(soundOn);
                soundSystem.volume = soundOn ? 1 : 0;
                if (soundOn && !ambience.asset) {
                    // `ambience.asset = 'snd-ambience'` on the element: it has the lazy asset
                    // load, and gives it to the engine's slot
                    app.assets.load(stage.ambience);
                    ambience.asset = stage.ambience.id;
                    sound.play('servo');
                    sound.play('blades');
                }
            },
            { signal }
        );

        for (const el of document.querySelectorAll('.chapters a, .button, .finishes label, .brand')) {
            el.addEventListener('pointerenter', () => play('tick', 0.95 + Math.random() * 0.1), { signal });
        }

        // The loops' levels follow how fast the scroll moves the parts they belong to: clip seconds
        // per second, inside the stretch of the clip where those parts move
        const loops = {
            servo: { level: 0, from: 3.0, to: 7.6, full: 1.2, volume: 0.55 },
            blades: { level: 0, from: 7.3, to: 8.9, full: 0.8, volume: 0.6 }
        };
        // Detents: a click for every stop a control turns through, read off the model's own nodes
        const detents = (
            [
                { name: 'shutter-dial', axis: 'y', step: 12, pitch: 1 },
                { name: 'exposure-dial', axis: 'y', step: 12, pitch: 1.12 },
                { name: 'aperture-ring', axis: 'z', step: 10, pitch: 0.9 }
            ] as const
        ).map((d) => ({ ...d, node: null as GraphNode | null, stop: null as number | null }));
        let lastClip = 0;

        const listen = (dt: number) => {
            if (!ambienceStarted && sound.slot('ambience')?.isLoaded) {
                ambienceStarted = true;
                sound.play('ambience');
            }
            const rate = dt > 0 ? Math.abs(clipTime - lastClip) / dt : 0;
            for (const [name, loop] of Object.entries(loops)) {
                const target = clipTime > loop.from && clipTime < loop.to ? Math.min(rate / loop.full, 1) : 0;
                // quick to rise, slower to fall, like a motor spinning down
                loop.level += (target - loop.level) * (1 - Math.exp(-dt * (target > loop.level ? 14 : 4)));
                const slot = sound.slot(name);
                if (slot) {
                    slot.volume = loop.volume * loop.level;
                    slot.pitch = 0.85 + 0.3 * loop.level;
                }
            }
            for (const d of detents) {
                d.node ??= model.findByName(d.name);
                if (!d.node) {
                    continue;
                }
                const stop = Math.round(d.node.getLocalEulerAngles()[d.axis] / d.step);
                if (d.stop !== null && stop !== d.stop) {
                    play('dial', d.pitch * (0.97 + Math.random() * 0.06));
                }
                d.stop = stop;
            }
            // the shutter fires as the iris closes
            if (lastClip < 8.7 && clipTime >= 8.7) {
                play('shutter');
            }
            lastClip = clipTime;
        };

        // --- a living frame -----------------------------------------------------------------------

        // The rail places the camera exactly; on top of that it breathes - a slow sway, as if
        // hand-held on a slider - and leans a degree toward the pointer. Neither happens with
        // reduced motion, and the lean only follows a mouse.
        const lean = { x: 0, y: 0, tx: 0, ty: 0 };
        window.addEventListener(
            'pointermove',
            (e) => {
                if (e.pointerType === 'mouse') {
                    lean.tx = (e.clientX / window.innerWidth) * 2 - 1;
                    lean.ty = (e.clientY / window.innerHeight) * 2 - 1;
                }
            },
            { signal }
        );
        let clock = 0;
        const breathe = (dt: number) => {
            if (reducedMotion.matches) {
                return;
            }
            clock += dt;
            const k = 1 - Math.exp(-dt * 2.5);
            lean.x += (lean.tx - lean.x) * k;
            lean.y += (lean.ty - lean.y) * k;
            const yaw = 0.35 * Math.sin(clock * 0.31) - 0.9 * lean.x;
            const pitch = 0.2 * Math.sin(clock * 0.23 + 1.3) - 0.5 * lean.y;
            camera.rotateLocal(pitch, yaw, 0);
        };

        // --- lights up ----------------------------------------------------------------------------

        // As the intro lifts, the studio powers up a light at a time: the practical bar flickers on
        // like a tube, then the top strip, the key, the fill and the reflections. Each comes up to
        // the level its markup gives it.
        const lightOf = (name: string) => lightLevel(entities.get(name)!.findComponent('light') as LightComponent);
        // `pc-sky.intensity` keeps what it is given and hands it to the scene
        let skyIntensity = SKY_INTENSITY;
        const sky: Level = {
            get value() {
                return skyIntensity;
            },
            set value(value) {
                skyIntensity = value;
                app.scene.skyboxIntensity = value;
            }
        };
        const powerUp = [
            { level: lightOf('bar-right'), delay: 0.15, duration: 0.7, flicker: true },
            { level: emissiveLevel(stage.lightBar), delay: 0.15, duration: 0.7, flicker: true },
            { level: lightOf('top-strip'), delay: 0.9, duration: 1.2, flicker: false },
            { level: lightOf('key'), delay: 1.3, duration: 1.6, flicker: false },
            { level: lightOf('fill'), delay: 1.7, duration: 1.6, flicker: false },
            { level: sky, delay: 1.5, duration: 2, flicker: false }
        ].map((p) => ({ ...p, full: p.level.value }));
        let poweredFor = reducedMotion.matches ? Infinity : -1;
        for (const p of powerUp) {
            if (poweredFor < 0) {
                p.level.value = 0;
            }
        }
        const lightsUp = (dt: number) => {
            if (poweredFor === Infinity || poweredFor < 0) {
                return;
            }
            poweredFor += dt;
            let done = true;
            for (const p of powerUp) {
                const t = math.clamp((poweredFor - p.delay) / p.duration, 0, 1);
                done &&= t >= 1;
                const level = p.flicker && t < 1 ? FLICKER[Math.floor(t * FLICKER.length)] : smoothstep(t);
                p.level.value = p.full * level;
            }
            if (done) {
                poweredFor = Infinity;
            }
        };

        // --- every frame, once the pose is final --------------------------------------------------

        let framesWithModel = 0;
        const onUpdate = (dt: number) => {
            breathe(dt);
            if (!finishMaterials && model.findByName('E1')) {
                finishMaterials = {
                    body: materialsNamed('Body Aluminum'),
                    chamfer: materialsNamed('Polished Chamfer')
                };
                glass = Array.from({ length: 12 }, (_, k) => materialsNamed(`Glass E${k + 1}`))
                    .flat()
                    .map((material) => ({ material, coated: material.specularityFactor }));
            }
            // lift the intro once the model has been on screen for a couple of frames, and power up
            if (finishMaterials && framesWithModel < 3 && ++framesWithModel === 3) {
                root.classList.add('is-loaded');
                poweredFor = Math.max(poweredFor, 0);
            }
            lightsUp(dt);
            placeCallouts();
            markChapter();
            blendFinish(dt);
            listen(dt);
        };
        app.on('update', onUpdate);

        for (const input of document.querySelectorAll('input[name="finish"]')) {
            input.addEventListener('change', () => play('dial', 0.8), { signal });
        }
        for (const button of document.querySelectorAll('.button')) {
            button.addEventListener('click', () => play('shutter'), { signal });
        }

        return () => {
            wired.abort();
            resized.disconnect();
            root.classList.remove('is-loaded');
            delete root.dataset.side;
            // <Application> may already have destroyed the app on unmount.
            if (!app.root) return;
            app.off('frameupdate', onFrameUpdate);
            app.off('update', onUpdate);
            // The levels the script took from the scene go back, for the next run to read
            for (const p of powerUp) {
                p.level.value = p.full;
            }
            softboxFace.value = softboxLevels.face;
            softboxLight.value = softboxLevels.light;
            for (const { material, coated } of glass ?? []) {
                material.specularityFactor = coated;
                material.update();
            }
            soundSystem.volume = 1;
        };
    }, [app, stage]);

    return (
        <>
            <Scene onReady={setStage} />
            {createPortal(
                <>
                    <style>{FRAME}</style>

                    {/* The intro: the wordmark draws itself while the scene loads */}
                    <div className="intro" aria-hidden="true">
                        <svg className="wordmark" viewBox="-0.06 -0.06 3.56 1.12">
                            <use href="#loci-strokes"></use>
                        </svg>
                        <p className="intro-status">Loading</p>
                    </div>

                    {/* Darkens the side of the frame the current chapter's copy is on */}
                    <div className="shade" aria-hidden="true"></div>

                    {/* Site chrome: wordmark, chapters, sound, pre-order */}
                    <header className="masthead">
                        <a className="brand" href="#top" aria-label="Loci, back to top">
                            <svg className="wordmark" viewBox="-0.06 -0.06 3.56 1.12" aria-hidden="true">
                                <defs>
                                    {/* The same strokes as the model's badge and the backdrop's light tubes */}
                                    <g
                                        id="loci-strokes"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="0.085"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <path pathLength="1" d="M0 0V1H0.56"></path>
                                        <path
                                            pathLength="1"
                                            d="M1.36 0A0.5 0.5 0 1 1 1.36 1A0.5 0.5 0 1 1 1.36 0"
                                        ></path>
                                        <path pathLength="1" d="M3.0516 0.1654A0.5 0.5 0 1 0 3.0516 0.8346"></path>
                                        <path pathLength="1" d="M3.44 0V1"></path>
                                    </g>
                                </defs>
                                <use href="#loci-strokes"></use>
                            </svg>
                        </a>
                        <nav className="chapters" aria-label="Chapters">
                            <a href="#design" className={active === 'design' ? 'is-active' : undefined}>
                                Design
                            </a>
                            <a href="#optics" className={active === 'optics' ? 'is-active' : undefined}>
                                Optics
                            </a>
                            <a href="#aperture" className={active === 'aperture' ? 'is-active' : undefined}>
                                Aperture
                            </a>
                            <a href="#specs" className={active === 'specs' ? 'is-active' : undefined}>
                                Specs
                            </a>
                        </nav>
                        <div className="masthead-actions">
                            <button className="sound-toggle" type="button" aria-pressed={soundOn} ref={toggle}>
                                <span className="sound-bars" aria-hidden="true">
                                    <i></i>
                                    <i></i>
                                    <i></i>
                                    <i></i>
                                </span>
                                <span className="sound-label">Sound</span>
                            </button>
                            <a className="button button-small" href="#yours">
                                Pre-order
                            </a>
                        </div>
                    </header>

                    {/* Progress through the chapters, at the right edge */}
                    <ol className="progress" aria-hidden="true">
                        {PROGRESS.map(({ chapters, label }) => (
                            <li
                                key={label}
                                data-for={chapters}
                                className={
                                    active !== null && chapters.split(' ').includes(active) ? 'is-active' : undefined
                                }
                            >
                                <span>{label}</span>
                            </li>
                        ))}
                    </ol>

                    {/* Labels pinned to points on the lens's glass. Each follows its anchor node in
                        the model across the screen while the clip time is inside data-time. */}
                    <div className="callouts" aria-hidden="true">
                        <div className="callout" data-anchor="anchor-coating" data-time="4.7 6.05">
                            <b>Nano-crystal coat</b>
                            <span>Front element</span>
                        </div>
                        <div className="callout" data-anchor="anchor-fluorite" data-time="4.9 6.1">
                            <b>Fluorite</b>
                            <span>Cemented doublet</span>
                        </div>
                        <div className="callout" data-anchor="anchor-ed" data-time="5.1 6.15">
                            <b>Extra-low dispersion</b>
                            <span>Two elements</span>
                        </div>
                        <div className="callout" data-anchor="anchor-aspherical" data-time="5.3 6.2">
                            <b>Aspherical</b>
                            <span>Both surfaces</span>
                        </div>
                    </div>

                    {/* The page's own iris: it closes over the frame as the lens's does, and opens
                        again on the last chapter. The original's script builds the blades. */}
                    <svg
                        className="iris-veil"
                        viewBox="-1 -1 2 2"
                        aria-hidden="true"
                        preserveAspectRatio="xMidYMid slice"
                        ref={veil}
                    >
                        {BLADES.map(({ d }, k) => (
                            <path key={k} d={d}></path>
                        ))}
                    </svg>

                    <Story active={active} />

                    <footer className="colophon">
                        <p>
                            Loci One is a fictional camera. This page is a{' '}
                            <a href="https://github.com/playcanvas/web-components">PlayCanvas Web Components</a>{' '}
                            example: the camera, its lights, its lens and the scroll-driven story are all declared in
                            its HTML.
                        </p>
                    </footer>
                </>,
                document.body
            )}
        </>
    );
}

/** The progress rail's items: the chapters each stands for, and its number. */
const PROGRESS = [
    { chapters: 'top', label: '00' },
    { chapters: 'design', label: '01' },
    { chapters: 'optics', label: '02' },
    { chapters: 'aperture', label: '03' },
    { chapters: 'yours specs', label: '04' }
];

const at = (percent: string) => ({ '--at': percent }) as CSSProperties;
const swatch = (color: string) => ({ '--swatch': color }) as CSSProperties;

/**
 * The story. Elements with data-shot are the timeline's beats: each is reached when it crosses
 * the middle of the screen, and names the shot the camera settles on there and the clip time the
 * model shows (data-time, seconds). data-veil closes the page's iris, and data-softbox is a
 * lighting cue: how far up the back soft box is. So the page's layout is the film's timing -
 * change a chapter's height in the CSS and its pacing changes with it.
 */
function Story({ active }: { active: string | null }) {
    const chapter = (id: string, classes = 'chapter') => (id === active ? `${classes} is-active` : classes);

    return (
        <main className="story">
            <section id="top" className={chapter('top', 'chapter chapter-hero')}>
                <i className="beat" style={at('0%')} data-shot="shot-hero" data-time="0"></i>
                <i className="beat" style={at('80%')} data-shot="shot-hero" data-time="0.9"></i>
                <div className="copy copy-hero">
                    <p className="eyebrow">Introducing Loci One</p>
                    <h1>
                        Don&apos;t take photos.
                        <br />
                        <em>Take places.</em>
                    </h1>
                    <p className="lede">
                        The first camera that captures depth at every pixel. Each frame is a place you can step back
                        into.
                    </p>
                    <a className="scroll-cue" href="#design">
                        <span>Scroll</span>
                        <i aria-hidden="true"></i>
                    </a>
                </div>
            </section>

            <section id="design" className={chapter('design')} data-side="right">
                <i className="beat" style={at('6%')} data-shot="shot-design" data-time="1.0"></i>
                <i className="beat" style={at('46%')} data-shot="shot-dial" data-time="2.2"></i>
                <i className="beat" style={at('88%')} data-shot="shot-top" data-time="3.0"></i>
                <div className="copy">
                    <p className="eyebrow">
                        <span>01</span> Design
                    </p>
                    <h2>Machined from a single block of aluminum.</h2>
                    <p>
                        A body milled from one billet, anodized graphite, finished by hand with diamond-cut chamfers
                        that catch every light in the room. Every dial lands on a detent you can feel.
                    </p>
                    <dl className="stats">
                        <div>
                            <dt>Weight</dt>
                            <dd>
                                382<small>g</small>
                            </dd>
                        </div>
                        <div>
                            <dt>Body</dt>
                            <dd>
                                128<small>×</small>76<small>×</small>38<small>mm</small>
                            </dd>
                        </div>
                        <div>
                            <dt>Sealing</dt>
                            <dd>IP53</dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section id="optics" className={chapter('optics', 'chapter chapter-long')} data-side="left">
                <i className="beat" style={at('4%')} data-shot="shot-glass-wide" data-time="3.0"></i>
                <i className="beat" style={at('40%')} data-shot="shot-glass-row" data-time="4.9" data-softbox="1"></i>
                <i className="beat" style={at('74%')} data-shot="shot-glass-macro" data-time="5.6" data-softbox="1"></i>
                <i className="beat" style={at('96%')} data-shot="shot-lens" data-time="6.1" data-softbox="0.5"></i>
                <div className="copy">
                    <p className="eyebrow">
                        <span>02</span> Optics
                    </p>
                    <h2>
                        Twelve elements. <em>Zero compromise.</em>
                    </h2>
                    <p>
                        A 35 mm f/1.4 with fluorite, extra-low-dispersion and aspherical glass, every surface
                        multi-coated so flare stays out and color stays true.
                    </p>
                    <dl className="stats">
                        <div>
                            <dt>Focal length</dt>
                            <dd>
                                35<small>mm</small>
                            </dd>
                        </div>
                        <div>
                            <dt>Maximum aperture</dt>
                            <dd>
                                <small>f/</small>1.4
                            </dd>
                        </div>
                        <div>
                            <dt>Construction</dt>
                            <dd>
                                12<small>in</small>9
                            </dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section id="aperture" className={chapter('aperture')} data-side="right">
                <i className="beat" style={at('8%')} data-shot="shot-lens" data-time="6.6"></i>
                <i className="beat" style={at('42%')} data-shot="shot-lens-front" data-time="7.5"></i>
                <i className="beat" style={at('82%')} data-shot="shot-iris" data-time="8.75" data-veil="0.15"></i>
                <i className="beat" style={at('100%')} data-shot="shot-iris" data-time="9.2" data-veil="1"></i>
                <div className="copy">
                    <p className="eyebrow">
                        <span>03</span> Aperture
                    </p>
                    <h2>
                        Nine blades. <em>Perfectly round light.</em>
                    </h2>
                    <p>
                        Rounded blades hold a circular opening from f/1.4 all the way down, so highlights out of focus
                        melt into soft, even bokeh.
                    </p>
                    <dl className="stats">
                        <div>
                            <dt>Range</dt>
                            <dd>
                                <small>f/</small>1.4<small>–</small>16
                            </dd>
                        </div>
                        <div>
                            <dt>Blades</dt>
                            <dd>
                                9<small>rounded</small>
                            </dd>
                        </div>
                    </dl>
                </div>
            </section>

            <section id="yours" className={chapter('yours', 'chapter chapter-final')} data-side="left">
                <i className="beat" style={at('4%')} data-shot="shot-yours" data-time="9.9" data-veil="1"></i>
                <i className="beat" style={at('34%')} data-shot="shot-yours" data-time="10.4"></i>
                <div className="copy">
                    <p className="eyebrow">
                        <span>04</span> Yours
                    </p>
                    <h2>Loci One.</h2>
                    <p>Three finishes, one lens, every place you will ever want to go back to.</p>
                    <fieldset className="finishes">
                        <legend>Finish</legend>
                        <label>
                            <input type="radio" name="finish" value="graphite" defaultChecked />
                            <span className="swatch" style={swatch('#4a4b4f')}></span>Graphite
                        </label>
                        <label>
                            <input type="radio" name="finish" value="silver" />
                            <span className="swatch" style={swatch('#c9cacd')}></span>Silver
                        </label>
                        <label>
                            <input type="radio" name="finish" value="sand" />
                            <span className="swatch" style={swatch('#b59a77')}></span>Sand
                        </label>
                    </fieldset>
                    <div className="buy">
                        <a className="button" href="#yours">
                            Pre-order <span className="price">$2,490</span>
                        </a>
                        <p className="ships">Ships spring 2027</p>
                    </div>
                </div>
            </section>

            <section id="specs" className={chapter('specs', 'chapter chapter-specs')} data-side="left">
                <i className="beat" style={at('70%')} data-shot="shot-yours-end" data-time="12"></i>
                <div className="copy">
                    <p className="eyebrow">Technical specifications</p>
                    <dl className="specs">
                        <div>
                            <dt>Sensor</dt>
                            <dd>61 MP full frame with a 1.2 M point depth array</dd>
                        </div>
                        <div>
                            <dt>Capture</dt>
                            <dd>8K spatial stills, 6K spatial video at 30 fps</dd>
                        </div>
                        <div>
                            <dt>Depth</dt>
                            <dd>0.3 to 40 m, ±1 mm at 2 m</dd>
                        </div>
                        <div>
                            <dt>Lens</dt>
                            <dd>35 mm f/1.4, 12 elements in 9 groups</dd>
                        </div>
                        <div>
                            <dt>Storage</dt>
                            <dd>1 TB internal, CFexpress Type B</dd>
                        </div>
                        <div>
                            <dt>Battery</dt>
                            <dd>420 spatial frames</dd>
                        </div>
                    </dl>
                </div>
            </section>
        </main>
    );
}
