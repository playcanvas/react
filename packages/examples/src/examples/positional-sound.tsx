import {
    Anim,
    Application,
    AudioListener,
    Camera,
    Entity,
    Environment,
    Light,
    Model,
    Script,
    Sound,
    useAssets
} from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import type { ContainerResource } from 'playcanvas';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Orbit } from '../scripts/orbit.mjs';

const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

const SCENE_ASSETS = [
    { src: asset('skies/dry-lake-bed-2k.rgbe.webp'), type: 'texture', options: { encoding: 'rgbe' as const } },
    { src: asset('models/walking-robot.glb'), type: 'container' },
    { src: asset('sounds/footsteps.mp3'), type: 'audio' }
] as const;

export default function PositionalSound() {
    return (
        <Application decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, robot, footsteps] = useAssets(SCENE_ASSETS);
    const animations = (robot.resource as ContainerResource).animations;

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting showSkybox={false} />
            <Entity name="camera-root">
                <Entity name="camera" position={[0, 1, 7]}>
                    <Camera clearColor="#8099e6" />
                    <AudioListener />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light" rotation={[45, 0, 0]}>
                <Light type="directional" castShadows />
            </Entity>
            <Model name="robot" asset={robot}>
                <Anim playing>
                    {animations.map((track) => (
                        <Anim.Clip key={track.name} name={track.name} track={track} />
                    ))}
                </Anim>
                <Sound maxDistance={12} positional>
                    <Sound.Slot name="footsteps" asset={footsteps} autoPlay loop />
                </Sound>
                <Script script={Orbit} />
            </Model>
        </>
    );
}
