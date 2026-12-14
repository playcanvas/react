import { SoundComponent } from 'playcanvas';
import type * as pc from 'playcanvas';
import { createElement } from 'react';
import type { Ref } from 'react';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { propValuesEqual } from '../props/equality.ts';
import { coerceAssetId } from '../props/math.ts';
import { HOST_SUBITEM } from '../reconciler/host-types.ts';
import type { SubItemAdapter } from '../reconciler/host-types.ts';
import { workaroundDetachSoundSlotAssetListener } from '../runtime/playcanvas-workarounds.ts';
import type { AssetInput } from '../types/props.ts';

import { createComponent } from './factory.ts';

export interface SoundSlotProps {
    name: string;
    asset?: AssetInput;
    autoPlay?: boolean;
    loop?: boolean;
    overlap?: boolean;
    pitch?: number;
    startTime?: number;
    duration?: number;
    volume?: number;
    ref?: Ref<pc.SoundSlot>;
}

// PlayCanvas checks overlap before propagating startTime and duration to existing instances.
const SLOT_KEYS = ['volume', 'pitch', 'loop', 'overlap', 'startTime', 'duration'] as const;

function attachSoundSlot(parent: unknown, props: Record<string, unknown>): pc.SoundSlot | null {
    if (!(parent instanceof SoundComponent)) {
        if (IS_DEV) {
            warnOnce(
                'subitem:sound-slot:parent',
                '@playcanvas/react: <Sound.Slot> must be rendered as a child of <Sound>.'
            );
        }
        return null;
    }

    const name = typeof props.name === 'string' && props.name.length > 0 ? props.name : 'Untitled';
    if (parent.slot(name)) {
        if (IS_DEV) {
            warnOnce(
                `subitem:sound-slot:duplicate:${name}`,
                `@playcanvas/react: Duplicate <Sound.Slot name="${name}"> on entity "${parent.entity.name}".`
            );
        }
        return null;
    }

    const options: Record<string, unknown> = {};
    const assetId = coerceAssetId(props.asset);
    if (assetId != null) {
        options.asset = assetId;
    }
    if (props.autoPlay !== undefined) options.autoPlay = Boolean(props.autoPlay);
    for (const key of SLOT_KEYS) {
        if (props[key] === undefined) continue;
        if (key === 'loop' || key === 'overlap') options[key] = Boolean(props[key]);
        else if (typeof props[key] === 'number') options[key] = props[key];
    }

    return parent.addSlot(name, options) ?? null;
}

function detachSoundSlot(item: unknown, parent: unknown): void {
    const slot = item as pc.SoundSlot;
    slot.stop();
    if (parent instanceof SoundComponent) {
        workaroundDetachSoundSlotAssetListener(slot, parent);
    }
    slot.asset = null;
    if (parent instanceof SoundComponent && parent.slots && parent.slot(slot.name) === slot) {
        parent.removeSlot(slot.name);
    }
}

function updateSoundSlot(
    item: unknown,
    parent: unknown,
    prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>
): boolean {
    if (!(parent instanceof SoundComponent)) {
        return false;
    }

    const slot = item as pc.SoundSlot;
    let mutated = false;

    for (const key of SLOT_KEYS) {
        if (propValuesEqual(prevProps[key], nextProps[key])) continue;
        if (key === 'loop' || key === 'overlap') {
            slot[key] = Boolean(nextProps[key]);
        } else {
            const fallback = key === 'volume' || key === 'pitch' ? 1 : 0;
            slot[key] = typeof nextProps[key] === 'number' ? nextProps[key] : fallback;
        }
        mutated = true;
    }

    const prevAutoPlay = Boolean(prevProps.autoPlay);
    const nextAutoPlay = Boolean(nextProps.autoPlay);
    if (prevAutoPlay !== nextAutoPlay) {
        if (IS_DEV) {
            warnOnce(
                `subitem:sound-slot:autoplay:${slot.name}`,
                `@playcanvas/react: Changing "autoPlay" on <Sound.Slot name="${slot.name}"> after mount does not start or stop playback. ` +
                    `Use a ref to call slot.play() / slot.stop() imperatively.`
            );
        }
        slot.autoPlay = nextAutoPlay;
        mutated = true;
    }

    const prevAssetId = coerceAssetId(prevProps.asset) ?? null;
    const nextAssetId = coerceAssetId(nextProps.asset) ?? null;
    if (!propValuesEqual(prevAssetId, nextAssetId)) {
        workaroundDetachSoundSlotAssetListener(slot, parent);
        if (nextAssetId == null) {
            slot.stop();
            slot.asset = null;
        } else {
            slot.asset = nextAssetId as number;
            // PlayCanvas SoundSlot.set asset() only triggers load(), never play().
            if (slot.autoPlay && parent.enabled && parent.entity.enabled) {
                slot.play();
            }
        }
        mutated = true;
    }

    return mutated;
}

const SOUND_SLOT_ADAPTER: SubItemAdapter = {
    attach: attachSoundSlot,
    update: updateSoundSlot,
    detach: detachSoundSlot
};

function SoundSlot({ ref, ...props }: SoundSlotProps) {
    return createElement(
        HOST_SUBITEM as never,
        {
            ...props,
            key: props.name,
            __descriptorKey: 'sound-slot',
            __adapter: SOUND_SLOT_ADAPTER,
            ref
        } as never
    );
}

export const Sound: ReturnType<typeof createComponent<'sound'>> & {
    Slot: typeof SoundSlot;
} = /* @__PURE__ */ Object.assign(/* @__PURE__ */ createComponent('sound'), {
    Slot: SoundSlot
});
