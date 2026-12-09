import { render, waitFor } from '@testing-library/react';
import type { Entity as PcEntity, SoundComponent } from 'playcanvas';
import { Asset, SoundSlot as PcSoundSlot } from 'playcanvas';
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';

import { Application } from '../Application.tsx';
import { Entity } from '../Entity.tsx';

import { AudioListener } from './AudioListener.tsx';
import { Sound, SoundSlot } from './Sound.tsx';

const tree = (ref: React.RefObject<PcEntity | null>, ui: React.ReactNode) => (
    <Application deviceTypes={['null']}>
        <Entity ref={ref}>{ui}</Entity>
    </Application>
);

/** Renders, and waits for the application to have mounted its entities. */
const mount = async (ref: React.RefObject<PcEntity | null>, ui: React.ReactNode) => {
    const view = render(ui);
    await waitFor(() => expect(ref.current).toBeTruthy());
    return view;
};

describe('Sound', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('adds a sound component with its props', async () => {
        const ref = React.createRef<PcEntity>();
        await mount(ref, tree(ref, <Sound positional={false} volume={0.5} maxDistance={12} />));

        const sound = ref.current!.sound!;
        expect(sound).toBeTruthy();
        expect(sound.positional).toBe(false);
        expect(sound.volume).toBe(0.5);
        expect(sound.maxDistance).toBe(12);
    });

    it('writes a prop only when it changes', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (positional: boolean, volume: number) =>
            tree(ref, <Sound positional={positional} volume={volume} />);
        const { rerender } = await mount(ref, ui(false, 1));

        // The engine's setter replaces every playing sound, so an unchanged prop must not reach it
        const positional = vi.spyOn(ref.current!.sound!, 'positional', 'set');

        rerender(ui(false, 0.5));
        expect(ref.current!.sound!.volume).toBe(0.5);
        expect(positional).not.toHaveBeenCalled();

        rerender(ui(true, 0.5));
        expect(positional).toHaveBeenCalledTimes(1);
        expect(ref.current!.sound!.positional).toBe(true);
    });

    it('removes the component when it unmounts', async () => {
        const ref = React.createRef<PcEntity>();
        const { rerender } = await mount(ref, tree(ref, <Sound />));
        expect(ref.current!.sound).toBeTruthy();

        rerender(tree(ref, null));
        expect(ref.current!.sound).toBeFalsy();
    });

    it('forwards a ref to the underlying SoundComponent', async () => {
        const entityRef = React.createRef<PcEntity>();
        const soundRef = React.createRef<SoundComponent>();
        const { rerender } = await mount(entityRef, tree(entityRef, <Sound ref={soundRef} />));

        expect(soundRef.current).toBe(entityRef.current!.sound);

        rerender(tree(entityRef, null));
        expect(soundRef.current).toBeNull();
    });

    it('throws when used outside of an Entity', () => {
        expect(() => render(<Sound />)).toThrow(
            '`useParent` must be used within an App or Entity via a ParentContext.Provider'
        );
    });
});

describe('SoundSlot', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('adds a slot to its Sound with the props it was given', async () => {
        const ref = React.createRef<PcEntity>();
        await mount(
            ref,
            tree(
                ref,
                <Sound>
                    <SoundSlot name="beep" loop overlap pitch={2} startTime={1} duration={3} volume={0.25} />
                    <SoundSlot name="plain" />
                </Sound>
            )
        );

        const beep = ref.current!.sound!.slot('beep')!;
        expect(beep.loop).toBe(true);
        expect(beep.overlap).toBe(true);
        expect(beep.pitch).toBe(2);
        expect(beep.startTime).toBe(1);
        expect(beep.volume).toBe(0.25);
        // @ts-expect-error The engine only reports the duration it was given once it has an asset
        expect(beep._duration).toBe(3);

        const plain = ref.current!.sound!.slot('plain')!;
        expect(plain.loop).toBe(false);
        expect(plain.autoPlay).toBe(false);
        expect(plain.volume).toBe(1);
    });

    it('adds each slot once under StrictMode', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = React.createRef<PcEntity>();
        await mount(
            ref,
            <StrictMode>
                {tree(
                    ref,
                    <Sound>
                        <SoundSlot name="beep" />
                    </Sound>
                )}
            </StrictMode>
        );

        expect(Object.keys(ref.current!.sound!.slots)).toEqual(['beep']);
        // The engine warns when a slot is added under a name that is taken
        expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('already exists'));
    });

    it('removes its slot when it unmounts, and leaves the others', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (both: boolean) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="a" />
                    {both && <SoundSlot name="b" />}
                </Sound>
            );
        const { rerender } = await mount(ref, ui(true));
        expect(Object.keys(ref.current!.sound!.slots).sort()).toEqual(['a', 'b']);

        rerender(ui(false));
        expect(Object.keys(ref.current!.sound!.slots)).toEqual(['a']);
    });

    it('renames a slot by replacing it', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (name: string) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name={name} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui('one'));
        rerender(ui('two'));

        expect(Object.keys(ref.current!.sound!.slots)).toEqual(['two']);
    });

    it('applies a prop when it changes', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (volume: number) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="beep" volume={volume} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui(1));
        const slot = ref.current!.sound!.slot('beep')!;

        rerender(ui(0.5));
        expect(ref.current!.sound!.slot('beep')).toBe(slot);
        expect(slot.volume).toBe(0.5);
    });

    it('leaves a value a script has set until its prop changes', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (volume: number, pitch: number) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="wind" volume={volume} pitch={pitch} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui(0, 1));
        const slot = ref.current!.sound!.slot('wind')!;

        // A script fades the wind in
        slot.volume = 0.8;

        rerender(ui(0, 2));
        expect(slot.pitch).toBe(2);
        expect(slot.volume).toBe(0.8);

        rerender(ui(0.3, 2));
        expect(slot.volume).toBe(0.3);
    });

    it('does not try to play an autoPlay slot that has no asset yet', async () => {
        const play = vi.spyOn(PcSoundSlot.prototype, 'play');
        const ref = React.createRef<PcEntity>();
        await mount(
            ref,
            tree(
                ref,
                <Sound>
                    <SoundSlot name="music" autoPlay />
                </Sound>
            )
        );

        expect(ref.current!.sound!.slot('music')!.autoPlay).toBe(true);
        expect(play).not.toHaveBeenCalled();
    });

    it('plays an autoPlay slot when its asset arrives after the slot', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (asset: Asset | null, autoPlay: boolean) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="music" asset={asset} autoPlay={autoPlay} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui(null, true));
        const slot = ref.current!.sound!.slot('music')!;
        const play = vi.spyOn(slot, 'play').mockImplementation(() => null as never);

        const asset = new Asset('music', 'audio', { url: 'music.mp3' });
        ref.current!.sound!.system.app.assets.add(asset);

        rerender(ui(asset, true));
        expect(slot.asset).toBe(asset.id);
        expect(play).toHaveBeenCalledTimes(1);

        // The same asset again does not start it a second time
        rerender(ui(asset, true));
        expect(play).toHaveBeenCalledTimes(1);
    });

    it('does not play a slot without autoPlay when its asset arrives', async () => {
        const ref = React.createRef<PcEntity>();
        const ui = (asset: Asset | null) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="beep" asset={asset} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui(null));
        const slot = ref.current!.sound!.slot('beep')!;
        const play = vi.spyOn(slot, 'play').mockImplementation(() => null as never);

        const asset = new Asset('beep', 'audio', { url: 'beep.mp3' });
        ref.current!.sound!.system.app.assets.add(asset);

        rerender(ui(asset));
        expect(slot.asset).toBe(asset.id);
        expect(play).not.toHaveBeenCalled();
    });

    it('survives its Sound being removed first', async () => {
        const ref = React.createRef<PcEntity>();
        const { rerender } = await mount(
            ref,
            tree(
                ref,
                <Sound>
                    <SoundSlot name="beep" />
                </Sound>
            )
        );

        expect(() => rerender(tree(ref, null))).not.toThrow();
        expect(ref.current!.sound).toBeFalsy();
    });

    it('warns when it is not inside a Sound', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = React.createRef<PcEntity>();
        await mount(ref, tree(ref, <SoundSlot name="lost" />));

        await waitFor(() =>
            expect(warn).toHaveBeenCalledWith(
                expect.anything(),
                expect.anything(),
                expect.stringContaining('<SoundSlot> must be a child of a <Sound>')
            )
        );
    });

    it('rejects empty and blank slot names with a warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = React.createRef<PcEntity>();
        await mount(
            ref,
            tree(
                ref,
                <Sound>
                    <SoundSlot name="" />
                    <SoundSlot name="   " />
                </Sound>
            )
        );

        expect(Object.keys(ref.current!.sound!.slots)).toEqual([]);
        await waitFor(() =>
            expect(warn).toHaveBeenCalledWith(
                expect.anything(),
                expect.anything(),
                expect.stringContaining('requires a non-empty "name" prop')
            )
        );
    });

    it('warns when a duplicate slot name is added and preserves the original slot', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = React.createRef<PcEntity>();
        await mount(
            ref,
            tree(
                ref,
                <Sound>
                    <SoundSlot name="dup" volume={0.4} />
                    <SoundSlot name="dup" volume={0.9} />
                </Sound>
            )
        );

        expect(Object.keys(ref.current!.sound!.slots)).toEqual(['dup']);
        expect(ref.current!.sound!.slot('dup')!.volume).toBe(0.4);
        await waitFor(() =>
            expect(warn).toHaveBeenCalledWith(
                expect.anything(),
                expect.anything(),
                expect.stringContaining('already exists on this <Sound>')
            )
        );
    });

    it('warns when autoPlay changes after mount and does not toggle playback', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const ref = React.createRef<PcEntity>();
        const ui = (asset: Asset | null, autoPlay: boolean) =>
            tree(
                ref,
                <Sound>
                    <SoundSlot name="toggle-test" asset={asset} autoPlay={autoPlay} />
                </Sound>
            );
        const { rerender } = await mount(ref, ui(null, false));
        const slot = ref.current!.sound!.slot('toggle-test')!;
        const play = vi.spyOn(slot, 'play').mockImplementation(() => null as never);

        const asset = new Asset('toggle-test', 'audio', { url: 'toggle.mp3' });
        ref.current!.sound!.system.app.assets.add(asset);

        rerender(ui(asset, false));
        expect(play).not.toHaveBeenCalled();

        rerender(ui(asset, true));
        expect(slot.autoPlay).toBe(false);
        expect(play).not.toHaveBeenCalled();
        await waitFor(() =>
            expect(warn).toHaveBeenCalledWith(
                expect.anything(),
                expect.anything(),
                expect.stringContaining('changing "autoPlay" after mount has no effect')
            )
        );
    });

    it('forwards a ref to the underlying SoundSlot', async () => {
        const entityRef = React.createRef<PcEntity>();
        const hornRef = React.createRef<PcSoundSlot>();
        const { rerender } = await mount(
            entityRef,
            tree(
                entityRef,
                <Sound>
                    <SoundSlot ref={hornRef} name="horn" />
                </Sound>
            )
        );

        expect(hornRef.current).toBe(entityRef.current!.sound!.slot('horn'));

        rerender(tree(entityRef, <Sound />));
        expect(hornRef.current).toBeNull();
    });
});

describe('AudioListener', () => {
    it('adds an audio listener component, and removes it when it unmounts', async () => {
        const ref = React.createRef<PcEntity>();
        const { rerender } = await mount(ref, tree(ref, <AudioListener />));
        expect(ref.current!.audiolistener).toBeTruthy();

        rerender(tree(ref, null));
        expect(ref.current!.audiolistener).toBeFalsy();
    });
});

// Compile-time checks that PublicProps filters out engine methods and component internals
const _soundPropsCheck: React.ComponentProps<typeof Sound> = {
    enabled: true,
    volume: 0.5,
    pitch: 1,
    positional: true,
    refDistance: 1,
    maxDistance: 100,
    rollOffFactor: 1,
    distanceModel: 'linear'
};
const _slotPropsCheck: React.ComponentProps<typeof SoundSlot> = { name: 'fx', duration: null };
const _listenerPropsCheck: React.ComponentProps<typeof AudioListener> = { enabled: true };
void _soundPropsCheck;
void _slotPropsCheck;
void _listenerPropsCheck;

// @ts-expect-error Engine methods must not be exposed as Sound props
const _badSoundMethod: React.ComponentProps<typeof Sound> = { play: () => null };
// @ts-expect-error Component internals must not be exposed as Sound props
const _badSoundInternal: React.ComponentProps<typeof Sound> = { entity: null };
// @ts-expect-error Component internals must not be exposed as AudioListener props
const _badListenerInternal: React.ComponentProps<typeof AudioListener> = { system: {} };
void _badSoundMethod;
void _badSoundInternal;
void _badListenerInternal;
