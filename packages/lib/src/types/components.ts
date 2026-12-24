import type * as pc from 'playcanvas';
import type { ReactNode, Ref } from 'react';

import type { PointerEventHandlers } from './events.ts';
import type { AssetInput, MergeOverride, Prettify, QuatInput, TransformOptions, Vec3Input } from './props.ts';

/**
 * Targeted refinements on top of PlayCanvas 2.24 `ComponentOptions<K>` where upstream
 * `.d.ts` leaves asset inputs, string unions, or children loose.
 */
export interface ComponentOverrideMap {
    render: {
        asset?: AssetInput;
        materialAssets?: readonly AssetInput[] | null;
        children?: ReactNode;
    };
    gsplat: {
        asset?: AssetInput;
        children?: ReactNode;
    };
    light: {
        type?: 'directional' | 'omni' | 'point' | 'spot';
        cookieAsset?: AssetInput;
    };
    element: {
        type?: 'group' | 'image' | 'text';
        fontAsset?: AssetInput;
        textureAsset?: AssetInput;
        spriteAsset?: AssetInput;
        materialAsset?: AssetInput;
        children?: ReactNode;
    };
    sprite: {
        type?: 'simple' | 'animated';
        spriteAsset?: AssetInput;
        children?: ReactNode;
    };
    sound: {
        children?: ReactNode;
    };
    anim: {
        rootBone?: pc.Entity | string | null;
        stateGraphAsset?: AssetInput;
        children?: ReactNode;
    };
    collision: {
        type?: 'box' | 'sphere' | 'capsule' | 'cylinder' | 'cone' | 'mesh' | 'compound';
        asset?: AssetInput;
        renderAsset?: AssetInput;
    };
    rigidbody: {
        type?: 'static' | 'dynamic' | 'kinematic';
    };
    screen: {
        scaleMode?: 'none' | 'blend';
    };
    particlesystem: {
        meshAsset?: AssetInput;
        colorMapAsset?: AssetInput;
        normalMapAsset?: AssetInput;
        renderAsset?: AssetInput;
    };
    button: {
        hoverSpriteAsset?: AssetInput;
        pressedSpriteAsset?: AssetInput;
        inactiveSpriteAsset?: AssetInput;
    };
}

type OverrideFor<K extends pc.ComponentName> = K extends keyof ComponentOverrideMap
    ? ComponentOverrideMap[K]
    : Record<never, never>;

/**
 * Zero-maintenance props derived directly from PlayCanvas 2.24 `ComponentOptions<K>`
 * and `ComponentMap[K]` (React 19 native `ref`, no `forwardRef`).
 */
export type ComponentProps<K extends pc.ComponentName> = Prettify<
    MergeOverride<TransformOptions<pc.ComponentOptions<K>>, OverrideFor<K>> & {
        ref?: Ref<pc.ComponentMap[K]>;
        /** Adopt-mode removal flag when mounted inside `<Node>` */
        remove?: boolean;
    }
>;

export interface EntityProps extends PointerEventHandlers {
    name?: string;
    position?: Vec3Input;
    scale?: Vec3Input | number;
    rotation?: Vec3Input;
    quaternion?: QuatInput;
    tags?: string | readonly string[];
    enabled?: boolean;
    ref?: Ref<pc.Entity>;
    children?: ReactNode;
}
