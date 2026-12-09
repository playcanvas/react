'use client';

import type { Asset, SoundComponent, SoundSlot as PcSoundSlot } from 'playcanvas';
import { Entity } from 'playcanvas';
import type { ReactNode } from 'react';
import { createContext, forwardRef, useContext, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

import { useApp, useComponent, useParent } from '../hooks/index.ts';
import type { PublicProps, Serializable } from '../utils/types-utils.ts';
import {
    applyProps,
    validatePropsPartial,
    createComponentDefinition,
    getStaticNullApplication,
    warnOnce
} from '../utils/validation.ts';

const NO_PROPS: SoundProps = {};
const NOTHING_APPLIED = { component: null, props: {} };

/**
 * The sound component of the nearest `<Sound>`, for its `<SoundSlot>` children. `null` until the
 * component exists.
 */
const SoundContext = createContext<SoundComponent | null | undefined>(undefined);

/**
 * The Sound component lets an entity play sounds. Each sound is a `<SoundSlot>` child, and the
 * props here are the settings the slots share: the overall volume and pitch, and how a positional
 * sound fades with its distance from the `<AudioListener>`.
 *
 * @param {SoundProps} props - The props to pass to the sound component.
 * @see https://api.playcanvas.com/engine/classes/SoundComponent.html
 *
 * @example
 * const { asset } = useAudio('music.mp3');
 *
 * <Entity>
 *   <Sound positional={false}>
 *     <SoundSlot name="music" asset={asset} autoPlay loop />
 *   </Sound>
 * </Entity>
 */
export const Sound = forwardRef<SoundComponent, SoundProps>(function Sound({ children, ...props }, ref) {
    const safeProps = validatePropsPartial(props, componentDefinition);

    // Adds and removes the component. The props are applied below.
    useComponent('sound', NO_PROPS, componentDefinition.schema);

    const app = useApp();
    const entity: Entity = useParent();
    const applied = useRef<{ component: SoundComponent | null; props: Record<string, unknown> }>(NOTHING_APPLIED);

    // A prop is only written when it changes. The engine's `positional` setter replaces every
    // sound that is playing with a new one, so writing it on each render would restart them.
    useLayoutEffect(() => {
        const sound = entity.sound;
        if (!sound) return;

        const last = applied.current.component === sound ? applied.current.props : {};
        const given = safeProps as Record<string, unknown>;
        applied.current = { component: sound, props: given };

        const changed = Object.fromEntries(
            Object.entries(given).filter(([key, value]) => key in sound && value !== last[key])
        );
        applyProps(sound, componentDefinition.schema, changed as SoundProps & Record<string, unknown>);
    });

    const [component, setComponent] = useState<SoundComponent | null>(null);

    // The slots are added to the component, and a child's effects run before its parent's. So the
    // slots are only rendered once the component exists, which is still before the browser paints.
    useLayoutEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the component is created by the effect above
        setComponent(entity.sound ?? null);
        return () => setComponent(null);
    }, [app, entity]);

    useImperativeHandle(ref, () => component as SoundComponent, [component]);

    return <SoundContext.Provider value={component}>{component ? children : null}</SoundContext.Provider>;
});

interface SoundProps extends Partial<Omit<Serializable<PublicProps<SoundComponent>>, 'slots'>> {
    /**
     * The `<SoundSlot>`s this component plays.
     */
    children?: ReactNode;
}

const componentDefinition = createComponentDefinition<SoundProps, SoundComponent>(
    'Sound',
    () => new Entity('mock-sound', getStaticNullApplication()).addComponent('sound') as SoundComponent,
    (component) => (component as SoundComponent).system.destroy(),
    { apiName: 'SoundComponent', exclude: ['slots'] }
);

/**
 * A SoundSlot is one named sound on its parent `<Sound>`: its audio asset, and how it plays.
 *
 * A slot with `autoPlay` starts once it mounts and has an asset. Any other slot is played via a
 * `ref` (`soundRef.current?.play('beep')` or `slotRef.current?.play()`) or through the entity's
 * sound component (`entity.sound.play('beep')`).
 *
 * @param {SoundSlotProps} props - The props to pass to the sound slot.
 * @see https://api.playcanvas.com/engine/classes/SoundSlot.html
 *
 * @example
 * <Sound>
 *   <SoundSlot name="engine" asset={engine} autoPlay loop volume={0.5} />
 *   <SoundSlot name="horn" asset={horn} overlap />
 * </Sound>
 */
export const SoundSlot = forwardRef<PcSoundSlot, SoundSlotProps>(function SoundSlot(
    {
        name,
        asset = null,
        autoPlay = false,
        loop = false,
        overlap = false,
        pitch = 1,
        startTime = 0,
        duration = null,
        volume = 1
    },
    ref
) {
    const sound = useContext(SoundContext);
    const [slot, setSlot] = useState<PcSoundSlot | null>(null);
    const slotRef = useRef<PcSoundSlot | null>(null);
    const props = { asset, autoPlay, loop, overlap, pitch, startTime, duration, volume };
    const latest = useRef(props);
    // What was last given to the slot. A prop is only written when it changes, so a value that a
    // script has set on the slot since, such as a volume it is fading, is left alone.
    const applied = useRef(props);
    const initialAutoPlay = useRef(autoPlay);

    if (sound === undefined) {
        warnOnce('<SoundSlot> must be a child of a <Sound>. It will not play.');
    }

    const isBlankName = typeof name !== 'string' || name.trim().length === 0;
    if (isBlankName) {
        warnOnce('<SoundSlot> requires a non-empty "name" prop. Empty names are ignored.');
    }

    useLayoutEffect(() => {
        latest.current = props;
    });

    // Only the name decides which slot this is. Every other prop is applied by the effect below.
    useLayoutEffect(() => {
        if (!sound || isBlankName) return;

        const given = latest.current;
        // The engine plays an autoPlay slot as it is added, and warns if it has nothing to play.
        // Without an asset yet, the slot is told about autoPlay afterwards, which only records it.
        const created = sound.addSlot(name, {
            ...given,
            asset: given.asset?.id,
            autoPlay: given.autoPlay && !!given.asset,
            duration: given.duration ?? undefined
        });
        if (!created) {
            warnOnce(
                `<SoundSlot name="${name}"> was not added because a slot named "${name}" already exists on this <Sound>.`
            );
            return;
        }
        created.autoPlay = given.autoPlay;
        slotRef.current = created;
        applied.current = given;
        initialAutoPlay.current = given.autoPlay;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- expose the newly created slot to the forwarded ref
        setSlot(created);

        return () => {
            slotRef.current = null;
            setSlot(null);
            // Removing the component removes its slots, and that happens before this runs
            if (sound.slot(name) === created) sound.removeSlot(name);
        };
    }, [sound, name, isBlankName]);

    useLayoutEffect(() => {
        const current = slotRef.current;
        if (!sound || !current) return;

        const last = applied.current;
        applied.current = props;

        if (autoPlay !== last.autoPlay) {
            warnOnce(
                `<SoundSlot name="${name}">: changing "autoPlay" after mount has no effect. Use a ref, <Sound enabled>, or conditional rendering to control playback.`
            );
        }
        if (loop !== last.loop) current.loop = loop;
        if (overlap !== last.overlap) current.overlap = overlap;
        if (pitch !== last.pitch) current.pitch = pitch;
        if (startTime !== last.startTime) current.startTime = startTime;
        if (volume !== last.volume) current.volume = volume;
        if (duration !== last.duration) current.duration = duration ?? 0;

        if (asset !== last.asset) {
            current.asset = asset?.id ?? null;
            // The engine starts an autoPlay slot when the slot is added. An asset usually arrives
            // later than that, because `useAsset` returns it once it has loaded, so start it here.
            if (asset && initialAutoPlay.current && current.isStopped && sound.enabled && sound.entity.enabled) {
                current.play();
            }
        }
    });

    useImperativeHandle(ref, () => slot as PcSoundSlot, [slot]);

    return null;
});

interface SoundSlotProps {
    /**
     * The non-empty name of the slot, unique within a `<Sound>`. Used to address the slot via
     * `entity.sound.play(name)`.
     */
    name: string;
    /**
     * The audio asset to play, as returned by `useAudio`.
     * @default null
     */
    asset?: Asset | null;
    /**
     * Start playing automatically once the slot mounts and has an asset.
     * Changing `autoPlay` after mount has no effect; use a `ref`, `<Sound enabled>`, or conditional
     * rendering to control playback.
     * @default false
     */
    autoPlay?: boolean;
    /**
     * Start again from the beginning when the sound reaches its end.
     * @default false
     */
    loop?: boolean;
    /**
     * Let the sound play over itself when it is played again before it has finished. Without it,
     * playing a sound again stops the one already playing.
     * @default false
     */
    overlap?: boolean;
    /**
     * The pitch to play at, relative to the recording. 1 is unchanged.
     * @default 1
     */
    pitch?: number;
    /**
     * Where in the recording to start from, in seconds.
     * @default 0
     */
    startTime?: number;
    /**
     * How much of the recording to play, in seconds. `null` plays to the end.
     * @default null
     */
    duration?: number | null;
    /**
     * The volume, from 0 to 1. It is multiplied by the volume of the `<Sound>`.
     * @default 1
     */
    volume?: number;
}

export { componentDefinition as soundComponentDefinition };
