import { Application, Entity } from '@playcanvas/react';
import { Anim, Camera, Light, Script, Sound, SoundSlot } from '@playcanvas/react/components';
import { useAudio } from '@playcanvas/react/hooks';
import type { Asset } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';

/** At module scope: the camera controls move the camera, and a new array would put it back. */
const CAMERA_AT: [number, number, number] = [0, 0, 7];

export default function BasicSound() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [nyanCat, setNyanCat] = useState<Asset | null>(null);
    const { asset: music } = useAudio(asset('sounds/nyan-cat.mp3'));

    return (
        <>
            <Entity name="camera" position={CAMERA_AT}>
                <Camera />
                <Script script={CameraControls} enableFly={false} enablePan={false} />
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" />
            </Entity>
            <Model src={asset('models/nyan-cat.glb')} onReady={(_entity, model) => setNyanCat(model)}>
                {/* <pc-anim> plays on its own. <Anim> re-applies `playing: false` on every render unless told otherwise. */}
                {nyanCat && <Anim asset={nyanCat} playing />}
            </Model>
            <Entity name="music">
                <Sound positional={false}>
                    {/* The original's slot has no name, which <pc-sound-slot> makes the empty string. */}
                    <SoundSlot name="" asset={music} autoPlay loop />
                </Sound>
            </Entity>
        </>
    );
}
