import {
    Application,
    Camera,
    DomPortal,
    Element,
    Entity,
    Light,
    Model,
    Render,
    Screen,
    Script,
    useApp,
    useAssets,
    useMaterial
} from '@playcanvas/react';
import { BLEND_NORMAL, LIGHTSHAPE_PUNCTUAL, LIGHTSHAPE_RECT, LIGHTSHAPE_SPHERE, Vec3 } from 'playcanvas';
import type { Entity as PcEntity, StandardMaterial } from 'playcanvas';
import { Bloom, CameraFrame, Rendering, Ssao } from 'playcanvas/scripts/esm/camera-frame.mjs';
import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { asset } from '../assets.ts';
import { AreaLightsShow, LightBar, LightFadeIn, LightShow, LightWave } from '../scripts/area-lights.mjs';

import './area-lights.css';

type Vec = [number, number, number];

const DECODERS = {
    basis: {
        glueUrl: asset('modules/basis/basis.wasm.js'),
        wasmUrl: asset('modules/basis/basis.wasm.wasm'),
        fallbackUrl: asset('modules/basis/basis.js')
    },
    draco: {
        jsUrl: asset('modules/draco/draco.wasm.js'),
        wasmUrl: asset('modules/draco/draco.wasm.wasm')
    }
};

const ASSETS = [
    { src: asset('json/area-light-luts.json'), type: 'json' },
    // The engine reads a texture as linear data unless told otherwise, so the color map says it
    // is sRGB; the normal and roughness maps are data and stay linear
    { src: asset('textures/metal-plates-color.webp'), type: 'texture', options: { data: { srgb: true } } },
    { src: asset('textures/metal-plates-normal.webp'), type: 'texture' },
    { src: asset('textures/metal-plates-roughness.webp'), type: 'texture' },
    { src: asset('models/oldsmobile-cutlass-supreme.glb'), type: 'container' }
] as const;

// The original gives cameraFrame a few values in each of its groups and the rest keep their
// defaults. <Script> assigns a prop whole, so each group here is the script's own with the
// original's values set on it.
const RENDERING = Object.assign(new Rendering(), {
    toneMapping: 'aces',
    samples: 4,
    renderFormat: 'rgba16',
    renderFormatFallback0: 'rg11b10',
    renderFormatFallback1: 'rgba8'
});
const SSAO = Object.assign(new Ssao(), { type: 'none' });
const BLOOM = Object.assign(new Bloom(), { enabled: true, intensity: 0.1, blurLevel: 4 });

const FOCUS = new Vec3(0, 1.72, -3.15);

/** The five joints of a row, peaking at the middle. Rows 1 to 5 are all this row. */
const JOINTS: Vec[] = [
    [-3.586, 0, 0],
    [-2.101, 0.392, 0],
    [0, 1.801, 0],
    [2.101, 0.392, 0],
    [3.586, 0, 0]
];

/** Where each of those rows hangs, from behind the car to above it. */
const ROWS: Vec[] = [
    [0, 2, -3.976],
    [0, 2.995, -3.14],
    [0, 3.557, -2.003],
    [0, 3.77, -0.775],
    [0, 3.851, 0.329]
];

/**
 * Which two joints each bar hangs between, and its length in meters where it is not the default
 * 1.8 m. The list runs from the back row forward, which is the order the show switches them on.
 */
const BARS: [string, string, number?][] = [
    ['r1-j2', 'r1-j4', 2.6],
    ['r1-j2', 'r2-j1'],
    ['r1-j2', 'r2-j3'],
    ['r1-j4', 'r2-j3'],
    ['r1-j4', 'r2-j5'],
    ['r2-j1', 'r3-j2'],
    ['r2-j3', 'r3-j2'],
    ['r2-j3', 'r3-j4'],
    ['r2-j5', 'r3-j4'],
    ['r3-j2', 'r4-j1'],
    ['r3-j2', 'r4-j3'],
    ['r3-j4', 'r4-j3'],
    ['r3-j4', 'r4-j5'],
    ['r4-j1', 'r5-j2'],
    ['r4-j3', 'r5-j2'],
    ['r4-j3', 'r5-j4'],
    ['r4-j5', 'r5-j4'],
    ['r5-j2', 'r6-j1'],
    ['r5-j4', 'r6-j1']
];

/** The five panels fanned out behind the car: where each stands and which way it faces. */
const COLUMNS: { position: Vec; rotation: Vec }[] = [
    { position: [-7.725, 4.813, -9.363], rotation: [-90, -69.98, 180] },
    { position: [-4.819, 4.813, -12.465], rotation: [-90, -15.34, 180] },
    { position: [0, 4.813, -13.306], rotation: [-90, 0, 180] },
    { position: [4.819, 4.813, -12.465], rotation: [-90, 15.34, 180] },
    { position: [7.725, 4.813, -9.363], rotation: [-90, 69.98, 180] }
];

/** The car's four lamps, two a side: where each beam starts and where the glow in its housing sits. */
const HEADLIGHTS: { beam: Vec; lamp: Vec }[] = [
    { beam: [-0.996, 0.821, -0.395], lamp: [-0.996, 0.821, -0.505] },
    { beam: [-0.809, 0.861, -0.386], lamp: [-0.809, 0.861, -0.496] },
    { beam: [0.809, 0.861, -0.386], lamp: [0.809, 0.861, -0.496] },
    { beam: [0.996, 0.821, -0.395], lamp: [0.996, 0.821, -0.505] }
];

/**
 * An area light spreads its intensity over its surface; a punctual light of the same intensity
 * is that whole output from a single point, which reads about ten times as harsh. The fallback
 * is dimmed to match, so the comparison is about the size of the lights and not their power.
 */
const PUNCTUAL_SCALE = 0.1;

/** Whether the panel's "Area lights" box is checked. */
const AreaLightsOn = createContext(true);

export default function AreaLights() {
    return (
        // Every pixel here is shaded by up to 33 lights, so the pixel ratio is capped at 2 -
        // a 3x display would pay half again for pixels it cannot show.
        <Application maxPixelRatio={2} decoders={DECODERS}>
            <LightsPanel>
                <Scene />
            </LightsPanel>
        </Application>
    );
}

/**
 * The panel and the state of its one control. The scene is handed in as children so that it
 * does not render again when the box is ticked: only what reads the context does, which is
 * each `ShapedLight`.
 */
function LightsPanel({ children }: { children: ReactNode }) {
    const [area, setArea] = useState(true);

    return (
        <AreaLightsOn value={area}>
            {children}
            <DomPortal target={document.body}>
                <div className="lights-panel example-panel">
                    <label>
                        <input
                            type="checkbox"
                            id="area-lights-toggle"
                            checked={area}
                            onChange={(event) => setArea(event.target.checked)}
                        />{' '}
                        Area lights
                    </label>
                    <p className="hint">
                        Off, every rect light falls back to a punctual spot at its center: the same lights, without
                        their size.
                    </p>
                </div>
            </DomPortal>
        </AreaLightsOn>
    );
}

function Scene() {
    const app = useApp();
    // area-light-luts names the lookup tables. Loading them is what turns the rect lights in
    // this page into true area lights: without the tables the engine has only a blank
    // placeholder, so a rect light gets no specular and a disk light emits nothing.
    const [luts, platesColor, platesNormal, platesRoughness, carAsset] = useAssets(ASSETS);

    useLayoutEffect(() => {
        const file = luts.resource as { LTC_MAT_1: number[]; LTC_MAT_2: number[] };
        app.setAreaLightLuts(file.LTC_MAT_1, file.LTC_MAT_2);
        app.scene.lighting.areaLightsEnabled = true;
    }, [app, luts]);

    // Materials. The floor is where the area lights show: a satin metal that reflects each bar
    // as a soft, correctly sized streak rather than a pinpoint. Its gloss is the inverted
    // roughness map alone: the scalar gloss multiplies the map BEFORE the inversion, so the
    // default of 0.25 would leave the floor at 0.93 - a mirror.
    const floor = useMaterial({
        diffuseMap: platesColor,
        diffuseMapTiling: [2, 2],
        normalMap: platesNormal,
        normalMapTiling: [2, 2],
        gloss: 1,
        glossMap: platesRoughness,
        glossMapChannel: 'r',
        glossMapTiling: [2, 2],
        glossInvert: true,
        useMetalness: true,
        metalness: 0.9
    });
    // The black housing of a light bar, and the tube itself: pure emissive, unlit, and alpha
    // blended so a bar can fade to nothing as it flickers on
    const housing = useMaterial({ diffuse: '#000000', useMetalness: true, metalness: 1 });
    const tube = useMaterial({ emissive: '#ffffff', useLighting: false, blendType: BLEND_NORMAL, metalness: 0 });

    return (
        <>
            {/* Scene. No sky: the showroom is lit by its lights alone, which is what lets the area
                lights' soft reflections read on the paint and the floor. */}
            {/* Camera. areaLightsShow below drives it round a focus point above the car's rear deck,
                so both the car and the rig behind it stay in frame; the position here is where the
                opening shot puts it. */}
            <Entity name="camera" position={[0, 1.92, 5.56]}>
                <Camera fov={45} nearClip={0.1} farClip={100} clearColor="#000000" />
                {/* Bloom is what makes the tubes and panels glow; everything else in the frame is
                    lit by the lights themselves */}
                <Script script={CameraFrame} rendering={RENDERING} ssao={SSAO} bloom={BLOOM} />
            </Entity>
            {/* The show's fade: a black screen-space image whose opacity areaLightsShow drops from
                1 to 0 after each cut. Drawn as UI, so the post-processing leaves it alone. */}
            <Entity name="fade">
                <Screen screenSpace scaleMode="none" />
                <Entity name="fade-image">
                    <Element type="image" anchor={[0, 0, 1, 1]} margin={[0, 0, 0, 0]} color="#000000" opacity={0} />
                </Entity>
            </Entity>
            {/* The show itself: three camera shots and the lights' on-off cycle, looping every 18
                seconds. Every LightShow, LightWave and LightFadeIn in the scene is restarted with
                each loop, each after its own delay. */}
            <Show />
            {/* Car. The model faces -Z with its front bumper on its origin, so it is turned to face
                the camera and its origin placed where the bumper should be. The scale is the
                original demo's: it shows the car at 6.9 m, a third over life size, and the rig,
                lights and camera are all laid out around that. The car's geometry is Draco
                compressed and its textures are KTX2 (Basis). */}
            <Model
                name="car"
                asset={carAsset}
                position={[0, 1.004, -0.203]}
                rotation={[0, 180, 0]}
                scale={[0.02869, 0.02869, 0.02869]}
            />
            {/* Floor */}
            <Entity name="floor" position={[0, 0, -3.74]} scale={[30, 1, 30]}>
                <Render type="plane" material={floor} castShadows={false} receiveShadows={false} />
            </Entity>
            {/* The rig: six rows of joints climbing from behind the car to above it, each row
                peaking at its middle, with a light bar hung between neighboring joints (stamped
                out below). The joints are bare entities - only the bars are seen. lightWave rolls
                the rows and joints in slow cosines, and the bars follow. */}
            <Entity name="rig" position={[0, -0.29, -3.68]}>
                <Script script={LightWave} delay={1.5} />
                {ROWS.map((position, row) => (
                    <Entity key={row} name={`row-${row + 1}`} position={position}>
                        {JOINTS.map((joint, j) => (
                            <Entity key={j} name={`r${row + 1}-j${j + 1}`} position={joint} />
                        ))}
                    </Entity>
                ))}
                {/* The apex: one joint out in front of the last row */}
                <Entity name="row-6" position={[0, 3.851, 0.329]}>
                    <Entity name="r6-j1" position={[0, 0.878, 1.175]} />
                </Entity>
            </Entity>
            <Bars housing={housing} tube={tube} />
            {/* Five 2 x 10 m panels fanned out behind the car, fading up over two seconds once the
                show starts its lights. The entity's scale is the light's size, and the strip
                inherits it. */}
            <Entity name="columns">
                {COLUMNS.map(({ position, rotation }, index) => (
                    <Entity
                        key={index}
                        name={`column-${index + 1}`}
                        position={position}
                        rotation={rotation}
                        scale={[2, 1, 10]}
                    >
                        <ShapedLight
                            type="spot"
                            shape={LIGHTSHAPE_RECT}
                            intensity={8}
                            range={12.5}
                            innerConeAngle={40}
                            outerConeAngle={88}
                        />
                        <Script script={LightFadeIn} delay={1.5} duration={2} />
                        <Entity name="strip" rotation={[0, 0, 180]}>
                            <Render type="plane" material={tube} />
                        </Entity>
                    </Entity>
                ))}
            </Entity>
            {/* A soft fill from low in front, so the car's nose is not lit by its own headlights
                alone */}
            <Entity name="fill" position={[0, -0.996, 3.573]} rotation={[90, 39.98, -90]} scale={[2.16, 2.16, 3.579]}>
                <ShapedLight
                    type="spot"
                    shape={LIGHTSHAPE_RECT}
                    intensity={2}
                    range={4.77}
                    innerConeAngle={88}
                    outerConeAngle={89}
                />
                <Script script={LightFadeIn} delay={1.5} duration={2.5} />
            </Entity>
            {/* Headlights, switched on a second in: a spot per lamp throws the beam onto the floor
                ahead, and a small sphere light inside each housing puts the glow on the lens
                itself. The car has two lamps a side. */}
            <Entity name="headlights">
                {HEADLIGHTS.map(({ beam }, index) => (
                    <Entity key={index} name={`beam-${index + 1}`} position={beam} rotation={[-62.9, 0, 0]}>
                        <Light
                            type="spot"
                            color="#f1e9c2"
                            intensity={2.66}
                            range={8}
                            innerConeAngle={4}
                            outerConeAngle={41}
                        />
                        <Script script={LightFadeIn} delay={1} duration={0.15} />
                    </Entity>
                ))}
                {HEADLIGHTS.map(({ lamp }, index) => (
                    <Entity key={index} name={`lamp-${index + 1}`} position={lamp} scale={[0.16, 0.16, 0.16]}>
                        <ShapedLight type="omni" shape={LIGHTSHAPE_SPHERE} color="#f1e9c2" intensity={12} range={0.4} />
                        <Script script={LightFadeIn} delay={1} duration={0.15} />
                    </Entity>
                ))}
            </Entity>
        </>
    );
}

/**
 * `entity:name` in a script attribute of the original: the engine entities of those names, once
 * the scene holds them.
 */
function useEntities(names: string[]): Map<string, PcEntity> | null {
    const app = useApp();
    const [entities, setEntities] = useState<Map<string, PcEntity> | null>(null);
    const key = names.join(',');
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the entities are only there to find once the scene has mounted, in an effect
        setEntities(new Map(key.split(',').map((name) => [name, app.root.findByName(name) as PcEntity])));
    }, [app, key]);
    return entities;
}

function Show() {
    const entities = useEntities(['camera', 'fade-image']);

    return (
        <Entity name="show">
            <Script
                script={AreaLightsShow}
                camera={entities?.get('camera')}
                fade={entities?.get('fade-image')}
                focusPoint={FOCUS}
            />
        </Entity>
    );
}

const JOINT_NAMES = [...new Set(BARS.flatMap(([pointA, pointB]) => [pointA, pointB]))];

/**
 * The light bars live here, one per pair of joints. lightShow switches them on a few at a time
 * and cycles their colors from then on.
 */
function Bars({ housing, tube }: { housing: StandardMaterial; tube: StandardMaterial }) {
    const joints = useEntities(JOINT_NAMES);

    return (
        <Entity name="bars">
            <Script script={LightShow} delay={1.5} />
            {joints &&
                BARS.map(([pointA, pointB, length = 1.8], index) => (
                    // One light bar: a black housing with a glowing tube on its face, and the
                    // light itself - a spot with a rect shape the size of the tube, so it emits
                    // from a 1.8 x 0.1 m strip rather than a point. A light emits along its
                    // entity's -Y, hence the 90 degree turn to face out of the housing along
                    // with the tube.
                    <Entity key={index} name={`bar-${index + 1}`}>
                        <Script script={LightBar} pointA={joints.get(pointA)} pointB={joints.get(pointB)} />
                        {/* The housing is a box, so its thickness is the last two components; the
                            tube and the light are a plane and a rect light, sized by their x and z */}
                        <Entity name="housing" scale={[length, 0.1, 0.1]}>
                            <Render type="box" material={housing} />
                        </Entity>
                        <Entity name="strip" position={[0, 0, -0.065]} rotation={[-90, 0, 0]} scale={[length, 1, 0.1]}>
                            <Render type="plane" material={tube} />
                        </Entity>
                        <Entity name="light" position={[0, 0, -0.065]} rotation={[90, 0, 0]} scale={[length, 1, 0.1]}>
                            <ShapedLight
                                type="spot"
                                shape={LIGHTSHAPE_RECT}
                                intensity={20}
                                range={16}
                                innerConeAngle={40}
                                outerConeAngle={70}
                            />
                        </Entity>
                    </Entity>
                ))}
        </Entity>
    );
}

/**
 * A `<pc-light shape>`: a light the panel's box can take the size away from.
 * Unticked, the light is a punctual one at the same place, dimmed to match; ticked, it is what
 * it was authored as. 1.0 diffs changed props only, so toggling shape and intensity leaves colors
 * driven by scripts untouched.
 */
function ShapedLight({ shape, intensity = 1, ...light }: ComponentProps<typeof Light> & { shape: number }) {
    const area = useContext(AreaLightsOn);
    return (
        <Light
            {...light}
            shape={area ? shape : LIGHTSHAPE_PUNCTUAL}
            intensity={area ? intensity : intensity * PUNCTUAL_SCALE}
        />
    );
}
