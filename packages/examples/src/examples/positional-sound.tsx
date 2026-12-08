import { Application, Entity } from '@playcanvas/react';
import { Anim, AudioListener, Camera, Light, Script, Sound, SoundSlot } from '@playcanvas/react/components';
import { useAudio } from '@playcanvas/react/hooks';
import type { Asset } from 'playcanvas';
import { useState } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Orbit } from '../scripts/orbit.mjs';

export default function PositionalSound() {
    return (
        <Application>
            <Sky src={asset('skies/dry-lake-bed-2k.rgbe.webp')} encoding="rgbe" enabled={false} lighting />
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
            <Robot />
        </Application>
    );
}

function Robot() {
    const [robot, setRobot] = useState<Asset | null>(null);
    const { asset: footsteps } = useAudio(asset('sounds/footsteps.mp3'));

    return (
        <Model name="robot" src={asset('models/walking-robot.glb')} onReady={(_entity, model) => setRobot(model)}>
            {/* <pc-anim> plays on its own. <Anim> re-applies `playing: false` on every render unless told otherwise. */}
            {robot && <Anim asset={robot} playing />}
            <Sound maxDistance={12} positional>
                {/* A <pc-sound-slot> with no name is the slot named ''. */}
                <SoundSlot name="" asset={footsteps} autoPlay loop />
            </Sound>
            <Script script={Orbit} />
        </Model>
    );
}
