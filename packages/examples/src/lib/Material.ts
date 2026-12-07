import { useMaterial as useStandardMaterial } from '@playcanvas/react/hooks';
import type { Asset, StandardMaterial } from 'playcanvas';
import { useLayoutEffect } from 'react';

type StandardMaterialProps = Parameters<typeof useStandardMaterial>[0];

/** The texture slots `<pc-material>` has. */
const MAPS = [
    'aoMap',
    'diffuseMap',
    'emissiveMap',
    'glossMap',
    'heightMap',
    'metalnessMap',
    'normalMap',
    'opacityMap'
] as const;
type MapName = (typeof MAPS)[number];

type ColorName = 'diffuse' | 'emissive' | 'specular';

/**
 * Props that `useMaterial` in @playcanvas/react 0.11 accepts in its types and
 * then drops: its schema is read off `StandardMaterial` itself, and these are
 * accessors one class up, on `Material`. They are assigned here instead.
 */
const DROPPED = ['blendType', 'depthBias', 'depthTest', 'depthWrite', 'flatShading', 'slopeDepthBias'] as const;

/** A CSS color name, a hex string, or the three components of `diffuse="0.84 0.84 0.84"`. */
type ColorProps = Partial<Record<ColorName, string | [number, number, number]>>;

/** The asset `useTexture` returns, where the original names a `<pc-asset>` id. `null` while it loads. */
type MapProps = Partial<Record<MapName, Asset | null>>;

export type MaterialProps = Omit<StandardMaterialProps, MapName | ColorName> & ColorProps & MapProps;

/**
 * The equivalent of `<pc-material>`: a `StandardMaterial` to hand to
 * `<Render material>`, where the original gives the element an `id` and
 * `<pc-render material="id">` names it.
 *
 *   <pc-material id="ground" diffuse="0.84 0.84 0.84" gloss="0.1">
 *   <pc-render type="plane" material="ground">
 *
 *   const ground = useMaterial({ diffuse: [0.84, 0.84, 0.84], gloss: 0.1 });
 *   <Render type="plane" material={ground} />
 *
 * It is a hook, so it is called in a component inside `<Application>`.
 *
 * Attributes are the `StandardMaterial` properties of the same name, in
 * camelCase, with enumerated strings as engine constants
 * (`blend-type="normal"` is `blendType: BLEND_NORMAL`). Two things are the
 * element's own and are kept:
 *
 * - it is metal/rough with `metalness` 0 unless told otherwise, where a bare
 *   `StandardMaterial` has `useMetalness` false and `metalness` 1;
 * - a texture slot takes an asset rather than a texture, and stays empty until
 *   the asset has loaded:
 *
 *       const { asset: tiles } = useTexture(asset('textures/dark-tiles.webp'));
 *       const ground = useMaterial({ diffuseMap: tiles });
 *
 *   The `<pc-asset>`'s own texture options go to `useTexture`, under `data`:
 *   `anisotropy="16"` is `useTexture(url, { data: { anisotropy: 16 } })`, and
 *   `srgb` is `{ data: { srgb: true } }`.
 *
 * The `roughness` and `roughness-map` aliases are not here: write them as what
 * they stand for, `gloss` or `glossMap` with `glossInvert: true`.
 */
export function useMaterial(props: MaterialProps = {}): StandardMaterial {
    const standard: Record<string, unknown> = { useMetalness: true, metalness: 0 };
    const dropped: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(props)) {
        if ((MAPS as readonly string[]).includes(key)) {
            const texture = (value as Asset | null)?.resource;
            if (texture) standard[key] = texture;
        } else if ((DROPPED as readonly string[]).includes(key)) {
            if (value !== undefined) dropped[key] = value;
        } else {
            standard[key] = value;
        }
    }

    const material = useStandardMaterial(standard as StandardMaterialProps);

    // Every render, after the library has applied its own props the same way.
    useLayoutEffect(() => {
        if (Object.keys(dropped).length === 0) return;
        Object.assign(material, dropped);
        material.update();
    });

    return material;
}
