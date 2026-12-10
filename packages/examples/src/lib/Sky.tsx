import { useApp, useTexture } from '@playcanvas/react/hooks';
import { EnvLighting, Quat, Vec3 } from 'playcanvas';
import type { Texture } from 'playcanvas';
import { useEffect } from 'react';

/**
 * What a texture holding packed HDR data needs, as `<pc-asset encoding>` sets it and as the
 * engine's own `.hdr` parser does: filtering or mipmapping would average the encoded bytes, which
 * does not average the colours they decode to, and the bytes are not gamma-encoded colour.
 */
const packed = (type: 'rgbe' | 'rgbp') => ({
    data: { type, mipmaps: false, minfilter: 'nearest', magfilter: 'nearest', srgb: false, addressv: 'clamp' }
});

/**
 * The `useTexture` props for each encoding. A port that loads the sky's texture itself, to wait
 * for it, passes the same ones so that it gets the sky's asset and not a second copy.
 */
export const PACKED = { rgbe: packed('rgbe'), rgbp: packed('rgbp') };

/**
 * The equivalent of `<pc-sky>`: shows an equirect HDR as the skybox and, with
 * `lighting`, lights the scene from it. `enabled={false}` hides the sky and
 * keeps its light, as the original does.
 *
 * `encoding` is `<pc-asset encoding>`: it says the image's pixels are packed HDR data, such as the
 * RGBE stored in a `.rgbe.webp`. Without it the engine would read them as ordinary colour.
 *
 * `<Environment>` in @playcanvas/react takes a prefiltered atlas for lighting
 * and can't build one from an HDR, so this goes through the app (STATUS.md,
 * "Library gaps the ports found").
 */
export function Sky({
    src,
    encoding,
    lighting = false,
    enabled = true,
    type = 'infinite',
    intensity = 1,
    rotation = [0, 0, 0],
    center = [0, 0.01, 0],
    scale = [100, 100, 100]
}: {
    src: string;
    encoding?: 'rgbe' | 'rgbp';
    lighting?: boolean;
    enabled?: boolean;
    type?: 'box' | 'dome' | 'infinite';
    intensity?: number;
    rotation?: [number, number, number];
    /** Where the box or dome sits, as a share of its size. */
    center?: [number, number, number];
    /** The size of the box or dome. */
    scale?: [number, number, number];
}) {
    const app = useApp();
    const { asset } = useTexture(src, encoding ? PACKED[encoding] : undefined);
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
    }, [app, asset, lighting]);

    // The sky's settings, in effects of their own: they are cheap to change and must not rebuild
    // the cubemap.
    useEffect(() => {
        if (!asset?.resource) return;
        const scene = app.scene;
        scene.sky.type = type;
        scene.sky.node.setLocalScale(new Vec3(sx, sy, sz));
        scene.sky.center = new Vec3(cx, cy, cz);
        scene.skyboxIntensity = intensity;
        scene.skyboxRotation = new Quat().setFromEulerAngles(rx, ry, rz);
    }, [app, asset, type, intensity, rx, ry, rz, cx, cy, cz, sx, sy, sz]);

    useEffect(() => {
        if (!asset?.resource) return;
        app.scene.sky.enabled = enabled;
    }, [app, asset, enabled]);

    return null;
}
