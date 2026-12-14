import { Application, Camera, Entity, Environment, Model, Script, useAssets } from '@playcanvas/react';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Vec4 } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { useRef } from 'react';

import { asset } from '../assets.ts';
import { TweenDescriptor, Tweener } from '../scripts/tweener.mjs';

const DECODERS = { meshopt: { decoder: MeshoptDecoder } };

const SCENE_ASSETS = [
    {
        src: asset('skies/octagon-lamps-photo-studio-2k.rgbe.webp'),
        type: 'texture',
        options: { encoding: 'rgbe' as const }
    },
    { src: asset('models/star.glb'), type: 'container' }
] as const;

const TWEENS = [
    Object.assign(new TweenDescriptor(), {
        path: 'localScale',
        start: new Vec4(1, 1, 1, 0),
        end: new Vec4(1.2, 1.2, 1.2, 0),
        duration: 500,
        easingFunction: 'Elastic',
        easingType: 'Out'
    }),
    Object.assign(new TweenDescriptor(), {
        path: 'localScale',
        start: new Vec4(1.2, 1.2, 1.2, 0),
        end: new Vec4(1, 1, 1, 0),
        duration: 500,
        easingFunction: 'Elastic',
        easingType: 'Out'
    }),
    Object.assign(new TweenDescriptor(), {
        path: 'localEulerAngles',
        start: new Vec4(0, 0, 0, 0),
        end: new Vec4(0, 360, 0, 0),
        duration: 2000,
        easingFunction: 'Elastic',
        easingType: 'Out'
    })
];

export default function Tweening() {
    return (
        <Application decoders={DECODERS}>
            <Scene />
        </Application>
    );
}

function Scene() {
    const [sky, starAsset] = useAssets(SCENE_ASSETS);
    const star = useRef<PcEntity | null>(null);
    const play = (index: number) => star.current?.script?.get(Tweener)?.play(index);

    return (
        <>
            <Environment src={sky} encoding="rgbe" lighting showSkybox={false} />
            <Entity name="camera" position={[0, 0, 3]}>
                <Camera clearColor="#8099e6" />
            </Entity>
            <Model
                name="star"
                asset={starAsset}
                ref={star}
                onPointerEnter={() => play(0)}
                onPointerLeave={() => play(1)}
                onClick={() => play(2)}
            >
                <Script script={Tweener} tweens={TWEENS} />
            </Model>
        </>
    );
}
