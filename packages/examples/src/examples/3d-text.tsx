// Ported from https://github.com/playcanvas/web-components/blob/main/examples/3d-text.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { useApp } from '@playcanvas/react/hooks';
import { fetchAsset } from '@playcanvas/react/utils';
import { Vec2, Vec3 } from 'playcanvas';
import type { Asset } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { Grid } from 'playcanvas/scripts/esm/grid.mjs';
import { useEffect, useState } from 'react';

import { asset } from '../assets.ts';
import { XrScripts } from '../lib/XrScripts.tsx';
import { Text3D } from '../scripts/text3d.mjs';

const FOCUS = new Vec3(0, 0.5, 0);
const ZOOM_RANGE = new Vec2(0.1, 10);

export default function Text3d() {
    return (
        <Application>
            <Scene />
        </Application>
    );
}

function Scene() {
    const arial = useBinary(asset('fonts/arial.ttf'));

    return (
        <>
            <Entity name="camera-root">
                <Entity name="camera" position={[-2, 1, 5]}>
                    <Camera clearColor="black" />
                    <Script script={CameraControls} focusPoint={FOCUS} zoomRange={ZOOM_RANGE} />
                </Entity>
                <XrScripts />
            </Entity>
            <Entity name="light" rotation={[45, -35, 0]}>
                <Light type="directional" castShadows shadowResolution={2048} />
            </Entity>
            <Entity name="3d-text">
                {arial && <Script script={Text3D} font={arial} text="3D Text" thickness={0.2} />}
            </Entity>
            <Entity name="grid">
                <Script script={Grid} />
            </Entity>
        </>
    );
}

/**
 * Library gap: `useAsset` loads textures, splats, containers, models and fonts, and refuses the
 * `binary` type the original's <pc-asset type="binary"> uses for the TTF. The library's own
 * `fetchAsset` takes any type. See notes/3d-text.md.
 */
function useBinary(src: string): Asset | null {
    const app = useApp();
    const [binary, setBinary] = useState<Asset | null>(null);

    useEffect(() => {
        let alive = true;
        fetchAsset({ app, url: src, type: 'binary' }).then((loaded) => alive && setBinary(loaded));
        return () => {
            alive = false;
        };
    }, [app, src]);

    return binary;
}
