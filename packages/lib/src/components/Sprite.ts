import { Asset, SpriteComponent } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { Ref } from 'react';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { propValuesEqual } from '../props/equality.ts';
import { coerceAssetId } from '../props/math.ts';
import { HOST_SUBITEM } from '../reconciler/host-types.ts';
import type { SubItemAdapter } from '../reconciler/host-types.ts';
import { workaroundRemoveSpriteClip } from '../runtime/playcanvas-workarounds.ts';
import type { AssetInput } from '../types/props.ts';

import { createComponent } from './factory.ts';

export interface SpriteClipProps {
    name: string;
    fps?: number;
    loop?: boolean;
    spriteAsset?: AssetInput;
    sprite?: pc.Sprite | null;
    ref?: Ref<pc.SpriteAnimationClip>;
}

function attachSpriteClip(parent: unknown, props: Record<string, unknown>): pc.SpriteAnimationClip | null {
    if (!(parent instanceof SpriteComponent)) {
        if (IS_DEV) {
            warnOnce(
                'subitem:sprite-clip:parent',
                '@playcanvas/react: <Sprite.Clip> must be rendered as a child of <Sprite>.'
            );
        }
        return null;
    }

    const name = typeof props.name === 'string' && props.name.length > 0 ? props.name : 'Untitled';
    if (parent.clip(name)) {
        if (IS_DEV) {
            warnOnce(
                `subitem:sprite-clip:duplicate:${name}`,
                `@playcanvas/react: Duplicate <Sprite.Clip name="${name}"> on entity "${parent.entity.name}".`
            );
        }
        return null;
    }

    const spriteAssetId = coerceAssetId(props.spriteAsset);
    const clip = parent.addClip({
        name,
        fps: typeof props.fps === 'number' ? props.fps : 0,
        loop: Boolean(props.loop),
        spriteAsset: spriteAssetId != null ? (spriteAssetId as number) : undefined
    });

    if (props.sprite !== undefined) {
        clip.sprite = props.sprite as pc.Sprite;
    }

    return clip;
}

function detachSpriteClip(item: unknown, parent: unknown): void {
    const clip = item as pc.SpriteAnimationClip & { _destroy?: () => void };
    if (parent instanceof SpriteComponent && parent.clips && clip.name && parent.clip(clip.name) === clip) {
        workaroundRemoveSpriteClip(parent, clip.name);
        return;
    }
    clip.stop();
    clip._destroy?.();
}

function updateSpriteClip(
    item: unknown,
    parent: unknown,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>
): boolean {
    if (!(parent instanceof SpriteComponent)) {
        return false;
    }

    const clip = item as pc.SpriteAnimationClip;
    let mutated = false;

    if (!propValuesEqual(prevProps.fps, nextProps.fps)) {
        clip.fps = typeof nextProps.fps === 'number' ? nextProps.fps : 0;
        mutated = true;
    }
    if (!propValuesEqual(prevProps.loop, nextProps.loop)) {
        clip.loop = Boolean(nextProps.loop);
        mutated = true;
    }

    const prevSpriteAssetId = coerceAssetId(prevProps.spriteAsset) ?? null;
    const nextSpriteAssetId = coerceAssetId(nextProps.spriteAsset) ?? null;
    if (!propValuesEqual(prevSpriteAssetId, nextSpriteAssetId)) {
        clip.spriteAsset = (nextSpriteAssetId ?? null) as unknown as number;
        // Clearing spriteAsset in PlayCanvas also sets clip.sprite = null; re-apply explicit sprite if still present.
        if (nextSpriteAssetId == null && nextProps.sprite !== undefined) {
            clip.sprite = nextProps.sprite as pc.Sprite;
        }
        mutated = true;
    }

    if (!propValuesEqual(prevProps.sprite, nextProps.sprite)) {
        if (nextProps.sprite !== undefined) {
            clip.sprite = nextProps.sprite as pc.Sprite;
        } else if (nextSpriteAssetId != null) {
            const assetRes =
                nextProps.spriteAsset instanceof Asset
                    ? (nextProps.spriteAsset.resource as pc.Sprite | null)
                    : ((parent.system?.app?.assets?.get(nextSpriteAssetId as number)?.resource as pc.Sprite | null) ??
                      null);
            clip.sprite = assetRes as pc.Sprite;
        } else {
            clip.sprite = null as unknown as pc.Sprite;
        }
        mutated = true;
    }

    return mutated;
}

const SPRITE_CLIP_ADAPTER: SubItemAdapter = {
    attach: attachSpriteClip,
    update: updateSpriteClip,
    detach: detachSpriteClip
};

function SpriteClip({ ref, ...props }: SpriteClipProps) {
    return createElement(
        HOST_SUBITEM as never,
        {
            ...props,
            key: props.name,
            __descriptorKey: 'sprite-clip',
            __adapter: SPRITE_CLIP_ADAPTER,
            ref
        } as never
    );
}

export const Sprite: ReturnType<typeof createComponent<'sprite'>> & {
    Clip: typeof SpriteClip;
} = /* @__PURE__ */ Object.assign(/* @__PURE__ */ createComponent('sprite'), {
    Clip: SpriteClip
});
