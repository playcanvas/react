import { Anim, Application, Camera, Entity, Light, Model, Script, Sound, useAssets } from '@playcanvas/react';
import type { ContainerResource } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';

import { asset } from '../assets.ts';

const ASSETS = [
    { src: asset('models/nyan-cat.glb'), type: 'container' },
    { src: asset('sounds/nyan-cat.mp3'), type: 'audio' }
] as const;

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
    const [nyanCat, music] = useAssets(ASSETS);
    const animations = (nyanCat.resource as ContainerResource).animations;

    return (
        <>
            <Entity name="camera" position={CAMERA_AT}>
                <Camera />
                <Script script={CameraControls} enableFly={false} enablePan={false} />
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" />
            </Entity>
            <Model asset={nyanCat}>
                <Anim playing>
                    {animations.map((clip, i) => (
                        <Anim.Clip key={clip.name || i} name={clip.name || `clip_${i}`} track={clip} />
                    ))}
                </Anim>
            </Model>
            <Entity name="music">
                <Sound positional={false}>
                    <Sound.Slot name="music" asset={music} autoPlay loop />
                </Sound>
            </Entity>
        </>
    );
}
