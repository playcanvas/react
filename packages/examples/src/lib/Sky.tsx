import { useApp, useTexture } from '@playcanvas/react/hooks';
import { EnvLighting, Quat, Vec3, type Texture } from 'playcanvas';
import { useEffect } from 'react';

/**
 * The equivalent of `<pc-sky>`: shows an equirect HDR as the skybox and, with
 * `lighting`, lights the scene from it. `enabled={false}` hides the sky and
 * keeps its light, as the original does.
 *
 * `<Environment>` in @playcanvas/react takes a prefiltered atlas for lighting
 * and can't build one from an HDR, so this goes through the app (PORTING.md,
 * "Library gaps").
 */
export function Sky({
    src,
    lighting = false,
    enabled = true,
    type = 'infinite',
    intensity = 1,
    rotation = [0, 0, 0],
    center = [0, 0.01, 0],
    scale = [100, 100, 100]
}: {
    src: string;
    lighting?: boolean;
    enabled?: boolean;
    type?: 'box' | 'dome' | 'infinite';
    intensity?: number;
    rotation?: [number, number, number];
    /** Where a `box` or `dome` sky sits its ground, as `<pc-sky center>`. */
    center?: [number, number, number];
    /** The size of a `box` or `dome` sky, as `<pc-sky scale>`. */
    scale?: [number, number, number];
}) {
    const app = useApp();
    const { asset } = useTexture(src, { mipmaps: false });
    const [rx, ry, rz] = rotation;
    const [cx, cy, cz] = center;
    const [sx, sy, sz] = scale;

    useEffect(() => {
        const source = asset?.resource as Texture | undefined;
        if (!source) return;
        const scene = app.scene;
        const skybox = EnvLighting.generateSkyboxCubemap(source);
        scene.skybox = skybox;
        let envAtlas: Texture | null = null;
        if (lighting) {
            const light = EnvLighting.generateLightingSource(source);
            envAtlas = EnvLighting.generateAtlas(light);
            light.destroy();
            scene.envAtlas = envAtlas;
        }
        scene.sky.type = type;
        scene.sky.node.setLocalScale(new Vec3(sx, sy, sz));
        scene.sky.center = new Vec3(cx, cy, cz);
        scene.skyboxIntensity = intensity;
        scene.skyboxRotation = new Quat().setFromEulerAngles(rx, ry, rz);
        return () => {
            // <Application> may already have destroyed the device on unmount.
            if (!app.graphicsDevice) return;
            if (app.scene) {
                app.scene.skybox = null;
                if (envAtlas) app.scene.envAtlas = null;
            }
            skybox.destroy();
            envAtlas?.destroy();
        };
    }, [app, asset, lighting, type, intensity, rx, ry, rz, cx, cy, cz, sx, sy, sz]);

    useEffect(() => {
        // Its own effect: scene.sky.enabled is cheap to flip and must not rebuild the cubemap.
        if (!asset?.resource) return;
        app.scene.sky.enabled = enabled;
    }, [app, asset, enabled]);

    return null;
}
