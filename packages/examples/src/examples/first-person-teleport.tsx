import { Application, Camera, Entity, GSplat, Light, Render, Script, useAssets, useMaterial } from '@playcanvas/react';
import { DEVICETYPE_WEBGL2 } from 'playcanvas';
import { memo } from 'react';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { FirstPersonTeleport } from '../scripts/first-person-teleport.mjs';

const DEVICES = [DEVICETYPE_WEBGL2];
const GRAPHICS = { antialias: false, stencil: false };

const ASSETS = [
    { src: asset('splats/statues/angel.sog'), type: 'gsplat' },
    { src: asset('splats/statues/angel-kneeling.sog'), type: 'gsplat' },
    { src: asset('splats/statues/angel-with-candlestick.sog'), type: 'gsplat' },
    { src: asset('splats/statues/massa.sog'), type: 'gsplat' },
    { src: asset('splats/statues/narcissus.sog'), type: 'gsplat' },
    { src: asset('splats/statues/st-peter.sog'), type: 'gsplat' },
    { src: asset('splats/statues/trumpet.sog'), type: 'gsplat' },
    { src: asset('textures/dark-tiles.webp'), type: 'texture', options: { data: { anisotropy: 16 } } }
] as const;

export default function FirstPersonTeleportExample() {
    return (
        <Application deviceTypes={DEVICES} graphicsDeviceOptions={GRAPHICS}>
            <Scene />
        </Application>
    );
}

const CameraRoot = memo(function CameraRoot() {
    return (
        <Entity name="camera-root">
            <Entity name="camera" position={[0, 1.7, 10]}>
                <Camera fov={60} />
                <Script script={FirstPersonTeleport} />
            </Entity>
            <XrScripts />
        </Entity>
    );
});

function Scene() {
    const [angel, angelKneeling, angelWithCandlestick, massa, narcissus, stPeter, trumpet, darkTiles] =
        useAssets(ASSETS);
    const ground = useMaterial({ diffuseMap: darkTiles, metalness: 0 });

    return (
        <>
            <CameraRoot />
            <Entity name="light" position={[2, 2, -2]} rotation={[45, -35, 0]}>
                <Light type="directional" />
            </Entity>
            <Entity name="ground" scale={[25, 25, 25]}>
                <Render type="plane" material={ground} />
            </Entity>
            <Entity name="statues">
                <Entity name="angel" position={[-5, 0.7, 0]} rotation={[180, 0, 0]}>
                    <GSplat asset={angel} unified />
                </Entity>
                <Entity name="angel-kneeling" position={[5, 0.7, 0]} rotation={[0, 0, 180]}>
                    <GSplat asset={angelKneeling} unified />
                </Entity>
                <Entity name="angel-with-candlestick" position={[-5, 0.7, 5]} rotation={[180, 0, 0]}>
                    <GSplat asset={angelWithCandlestick} unified />
                </Entity>
                <Entity name="massa" position={[0, 0.7, -5]} rotation={[0, 0, 180]}>
                    <GSplat asset={massa} unified />
                </Entity>
                <Entity name="narcissus" position={[5, 0.7, 5]} rotation={[180, 0, 0]}>
                    <GSplat asset={narcissus} unified />
                </Entity>
                <Entity name="st-peter" position={[5, 0.7, -5]} rotation={[0, 0, 180]}>
                    <GSplat asset={stPeter} unified />
                </Entity>
                <Entity name="trumpet" position={[-5, 0.7, -5]} rotation={[0, 0, 180]}>
                    <GSplat asset={trumpet} unified />
                </Entity>
            </Entity>
        </>
    );
}
