import {
    Application,
    Camera,
    Entity,
    Environment,
    Model,
    Node,
    Render,
    Script,
    Sky,
    useAssets,
    useMaterial
} from '@playcanvas/react';
import { DEVICETYPE_WEBGL2, TONEMAP_NEUTRAL, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { BakedAo } from '../scripts/baked-ao.mjs';
import { ChooseColor } from '../scripts/choose-color.mjs';

const DECODERS = {
    draco: {
        jsUrl: asset('modules/draco/draco.wasm.js'),
        wasmUrl: asset('modules/draco/draco.wasm.wasm')
    }
};

const ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/porsche-911-carrera-4s.glb'), type: 'container' }
] as const;

const FOCUS = new Vec3(0, 0.5, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(2.5, 15);

const DEVICES = [DEVICETYPE_WEBGL2];

export default function CarConfigurator() {
    return (
        <Application deviceTypes={DEVICES} decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, carAsset] = useAssets(ASSETS);

    // Materials (the ground's diffuse is tuned so its lit value matches the backdrop)
    const ground = useMaterial({ diffuse: [0.84, 0.84, 0.84], metalness: 0, gloss: 0.1 });

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting />
            <Sky enabled={false} />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 1.75, 5]}>
                    {/* renderSceneColorMap is not in the original. The car's "lights" material
                        refracts, which needs the scene color map, and neither page asks for one.
                        The original's engine build says nothing; the debug build this runs on
                        logs an error for it every load. The picture is the same either way. */}
                    <Camera fov={35} toneMapping={TONEMAP_NEUTRAL} renderSceneColorMap />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={false}
                        focusPoint={FOCUS}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
                <XrScripts />
            </Entity>
            <Model name="car" asset={carAsset} position={[0, 0.625, 0]} rotation={[0, -90, 0]}>
                {/* The GLB bakes caption text (and a shadow) into its ground plane - hide
                    it and let the baked AO ground below provide a real one instead */}
                <Node name="Plane" enabled={false} />
                <Script script={ChooseColor} />
            </Model>
            <Entity name="ground" scale={[20, 1, 20]}>
                <Render type="plane" castShadows={false} material={ground} />
                <Script script={BakedAo} />
            </Entity>
        </>
    );
}
