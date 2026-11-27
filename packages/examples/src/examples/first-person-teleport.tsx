// Ported from https://github.com/playcanvas/web-components/blob/main/examples/first-person-teleport.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, GSplat, Light, Render, Script } from '@playcanvas/react/components';
import { useSplat, useTexture } from '@playcanvas/react/hooks';
import { memo } from 'react';

import { asset } from '../assets.ts';
import { useMaterial } from '../lib/Material.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { FirstPersonTeleport } from '../scripts/first-person-teleport.mjs';

const GRAPHICS = { antialias: false, stencil: false };

export default function FirstPersonTeleportExample() {
    return (
        <Application graphicsDeviceOptions={GRAPHICS}>
            <Scene />
        </Application>
    );
}

/**
 * The camera, as a memoized component of its own so that it renders once. An <Entity> sets its
 * position and rotation again every time it renders, and the scene renders again as each statue
 * arrives, which would put a visitor who had already walked off back at the start.
 */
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
    const { asset: angel } = useSplat(asset('splats/statues/angel.sog'));
    const { asset: angelKneeling } = useSplat(asset('splats/statues/angel-kneeling.sog'));
    const { asset: angelWithCandlestick } = useSplat(asset('splats/statues/angel-with-candlestick.sog'));
    const { asset: massa } = useSplat(asset('splats/statues/massa.sog'));
    const { asset: narcissus } = useSplat(asset('splats/statues/narcissus.sog'));
    const { asset: stPeter } = useSplat(asset('splats/statues/st-peter.sog'));
    const { asset: trumpet } = useSplat(asset('splats/statues/trumpet.sog'));
    const { asset: darkTiles } = useTexture(asset('textures/dark-tiles.png'), { data: { anisotropy: 16 } });
    const ground = useMaterial({ diffuseMap: darkTiles });

    return (
        <>
            <CameraRoot />
            <Entity name="light" position={[2, 2, -2]} rotation={[45, -35, 0]}>
                <Light type="directional" />
            </Entity>
            <Entity name="ground" scale={[25, 25, 25]}>
                <Render type="plane" material={ground} />
            </Entity>
            {/* `unified` is the engine's default and so the original's; <GSplat> defaults it to false. */}
            <Entity name="statues">
                <Entity name="angel" position={[-5, 0.7, 0]} rotation={[180, 0, 0]}>
                    {angel && <GSplat asset={angel} unified />}
                </Entity>
                <Entity name="angel-kneeling" position={[5, 0.7, 0]} rotation={[0, 0, 180]}>
                    {angelKneeling && <GSplat asset={angelKneeling} unified />}
                </Entity>
                <Entity name="angel-with-candlestick" position={[-5, 0.7, 5]} rotation={[180, 0, 0]}>
                    {angelWithCandlestick && <GSplat asset={angelWithCandlestick} unified />}
                </Entity>
                <Entity name="massa" position={[0, 0.7, -5]} rotation={[0, 0, 180]}>
                    {massa && <GSplat asset={massa} unified />}
                </Entity>
                <Entity name="narcissus" position={[5, 0.7, 5]} rotation={[180, 0, 0]}>
                    {narcissus && <GSplat asset={narcissus} unified />}
                </Entity>
                <Entity name="st-peter" position={[5, 0.7, -5]} rotation={[0, 0, 180]}>
                    {stPeter && <GSplat asset={stPeter} unified />}
                </Entity>
                <Entity name="trumpet" position={[-5, 0.7, -5]} rotation={[0, 0, 180]}>
                    {trumpet && <GSplat asset={trumpet} unified />}
                </Entity>
            </Entity>
        </>
    );
}
