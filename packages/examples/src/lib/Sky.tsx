import { useApp, useTexture } from '@playcanvas/react/hooks';
import { EnvLighting, Quat, Vec3, type Texture } from 'playcanvas';
import { useEffect } from 'react';

/**
 * The equivalent of `<pc-sky asset lighting>`: shows an equirect HDR as the
 * skybox and, with `lighting`, lights the scene from it.
 *
 * `<Environment>` in @playcanvas/react 0.11 takes a prefiltered atlas for
 * lighting and can't build one from an HDR, so this goes through the app.
 * It is a gap in the library, noted in PORTING.md.
 */
export function Sky({ src, lighting = false, type = 'infinite', intensity = 1, rotation = [0, 0, 0] }: {
    src: string;
    lighting?: boolean;
    type?: 'box' | 'dome' | 'infinite';
    intensity?: number;
    rotation?: [number, number, number];
}) {
    const app = useApp();
    const { asset } = useTexture(src, { mipmaps: false });
    const [rx, ry, rz] = rotation;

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
        scene.sky.node.setLocalScale(new Vec3(100, 100, 100));
        scene.sky.center = new Vec3(0, 0.01, 0);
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
    }, [app, asset, lighting, type, intensity, rx, ry, rz]);

    return null;
}
