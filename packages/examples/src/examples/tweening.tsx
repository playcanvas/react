// Ported from https://github.com/playcanvas/web-components/blob/main/examples/tweening.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Script } from '@playcanvas/react/components';
import { DEVICETYPE_WEBGL2, DEVICETYPE_WEBGPU, Vec4 } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { useRef } from 'react';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Sky } from '../lib/Sky.tsx';
import { Tweener } from '../scripts/tweener.mjs';

// <pc-app> with no `backend` asks for WebGPU and falls back to WebGL 2. <Application> defaults to WebGL 2 alone.
const DEVICE_TYPES = [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];

const TWEENS = [
    {
        path: 'localScale',
        start: new Vec4(1, 1, 1, 0),
        end: new Vec4(1.2, 1.2, 1.2, 0),
        duration: 500,
        easingFunction: 'Elastic',
        easingType: 'Out'
    },
    {
        path: 'localScale',
        start: new Vec4(1.2, 1.2, 1.2, 0),
        end: new Vec4(1, 1, 1, 0),
        duration: 500,
        easingFunction: 'Elastic',
        easingType: 'Out'
    },
    {
        path: 'localEulerAngles',
        start: new Vec4(0, 0, 0, 0),
        end: new Vec4(0, 360, 0, 0),
        duration: 2000,
        easingFunction: 'Elastic',
        easingType: 'Out'
    }
];

export default function Tweening() {
    const star = useRef<PcEntity | null>(null);
    const play = (index: number) =>
        (star.current?.script as unknown as { tweener: Tweener } | undefined)?.tweener.play(index);

    return (
        <Application deviceTypes={DEVICE_TYPES}>
            <Sky src={asset('skies/octagon-lamps-photo-studio-2k.hdr')} enabled={false} lighting />
            <Entity name="camera" position={[0, 0, 3]}>
                <Camera clearColor="#8099e6" />
            </Entity>
            <Model
                name="star"
                src={asset('models/star.glb')}
                onReady={(entity) => (star.current = entity)}
                // <Entity> has no pointerenter/pointerleave. Its over/out bubble to this entity only when the pointer
                // enters or leaves the whole model, which is the same moment (notes/tweening.md).
                onPointerOver={() => play(0)}
                onPointerOut={() => play(1)}
                onClick={() => play(2)}
            >
                <Script script={Tweener} tweens={TWEENS} />
            </Model>
        </Application>
    );
}
