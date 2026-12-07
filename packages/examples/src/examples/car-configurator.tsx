// Ported from https://github.com/playcanvas/web-components/blob/main/examples/car-configurator.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Render, Script } from '@playcanvas/react/components';
import { TONEMAP_NEUTRAL, Vec2, Vec3 } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { Model } from '../lib/Model.tsx';
import { Node } from '../lib/Node.tsx';
import { Sky } from '../lib/Sky.tsx';
import { Wasm } from '../lib/Wasm.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';
import { BakedAo } from '../scripts/baked-ao.mjs';
import { ChooseColor } from '../scripts/choose-color.mjs';

const FOCUS = new Vec3(0, 0.5, 0);
const PITCH_RANGE = new Vec2(-90, 0);
const ZOOM_RANGE = new Vec2(2.5, 15);

export default function CarConfigurator() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    // Materials (the ground's diffuse is tuned so its lit value matches the backdrop)
    const ground = useMaterial({ diffuse: [0.84, 0.84, 0.84], metalness: 0, gloss: 0.1 });

    // bakedAo bakes once every <pc-model> in the document has its content, and there are none
    // here, so it would bake an empty scene the moment it starts. The ground waits for the car.
    const [car, setCar] = useState(false);

    return (
        <>
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.hdr')} enabled={false} lighting />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 1.75, 5]}>
                    {/* renderSceneColorMap is not in the original. The car's "lights" material
                        refracts, which needs the scene color map, and neither page asks for one.
                        The original's engine build says nothing; the debug build this runs on
                        logs an error for it every load. The picture is the same either way
                        (notes/car-configurator.md). */}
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
            <Wasm modules={['DracoDecoderModule']}>
                <Model
                    name="car"
                    src={asset('models/porsche-911-carrera-4s.glb')}
                    position={[0, 0.625, 0]}
                    rotation={[0, -90, 0]}
                    onReady={() => setCar(true)}
                >
                    {/* The GLB bakes caption text (and a shadow) into its ground plane - hide
                        it and let the baked AO ground below provide a real one instead */}
                    <Node name="Plane" enabled={false} />
                    <Script script={ChooseColor} />
                </Model>
            </Wasm>
            {car && (
                <Entity name="ground" scale={[20, 1, 20]}>
                    <Render type="plane" castShadows={false} material={ground} />
                    <Script script={BakedAo} />
                </Entity>
            )}
        </>
    );
}
