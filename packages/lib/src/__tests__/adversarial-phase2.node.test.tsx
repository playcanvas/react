import {
    AnimTrack,
    Asset,
    BLEND_NORMAL,
    Color,
    CULLFACE_NONE,
    Quat,
    Script as PcScript,
    ShaderMaterial as PcShaderMaterial,
    StandardMaterial as PcStandardMaterial,
    Texture,
    Vec2,
    Vec3
} from 'playcanvas';
import type {
    AnimComponent,
    AnimComponentLayer,
    CameraComponent,
    Entity as PcEntity,
    LightComponent,
    RenderComponent,
    Scene as PcScene,
    SoundComponent,
    SoundSlot,
    SpriteAnimationClip,
    SpriteComponent
} from 'playcanvas';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    Anim,
    Camera,
    Component,
    Entity,
    Environment,
    Fog,
    Light,
    Render,
    Resource,
    Scene,
    Script,
    ShaderMaterial,
    Sky,
    Sound,
    Sprite,
    StandardMaterial,
    createComponent,
    createResource,
    useMaterial,
    useShaderMaterial
} from '../core.ts';
import { resetWarningsForTests } from '../props/env.ts';
import { createTestRoot } from '../testing.ts';

afterEach(() => {
    vi.restoreAllMocks();
    resetWarningsForTests();
});

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Phase 2 Adversarial Tests ($label)', ({ strictMode }) => {
    // -------------------------------------------------------------------------
    // 1. <Sound> + <Sound.Slot> edge cases
    // -------------------------------------------------------------------------
    describe('<Sound> + <Sound.Slot>', () => {
        it('handles late-arriving asset with autoPlay, warns on post-mount autoPlay change, cleans up on removeSlot, and causes 0 demand wakeups on unrelated re-render', async () => {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const soundRef = { current: null as SoundComponent | null };
            const slotRef = { current: null as SoundSlot | null };

            const audioAsset = new Asset('boom', 'audio');
            t.app.assets.add(audioAsset);

            function SoundHarness({
                asset,
                autoPlay,
                showSlot,
                unrelated
            }: {
                asset: Asset | number | null;
                autoPlay: boolean;
                showSlot: boolean;
                unrelated: number;
            }) {
                void unrelated;
                return createElement(
                    Entity,
                    { name: 'audio-box' },
                    createElement(
                        Sound,
                        { positional: false, ref: soundRef },
                        showSlot
                            ? createElement(Sound.Slot, {
                                  name: 'sfx',
                                  asset,
                                  autoPlay,
                                  volume: 0.7,
                                  ref: slotRef
                              })
                            : null
                    )
                );
            }

            // Mount with asset={null} and autoPlay={true}
            await t.render(
                createElement(SoundHarness, {
                    asset: null,
                    autoPlay: true,
                    showSlot: true,
                    unrelated: 0
                })
            );

            const sound = soundRef.current!;
            const slot = slotRef.current!;
            expect(sound).toBeDefined();
            expect(slot).toBe(sound.slot('sfx'));
            expect(slot.asset).toBeFalsy();
            expect(slot.autoPlay).toBe(true);

            // Unrelated re-render causes 0 invalidate() wakeups in frameloop="demand"
            const invalidateSpy = vi.spyOn(t.container.scheduler, 'invalidate');
            await t.render(
                createElement(SoundHarness, {
                    asset: null,
                    autoPlay: true,
                    showSlot: true,
                    unrelated: 1
                })
            );
            expect(invalidateSpy).not.toHaveBeenCalled();

            // Late-arriving Asset updates slot.asset to asset.id and triggers play()
            const playSpy = vi.spyOn(slot, 'play');
            await t.render(
                createElement(SoundHarness, {
                    asset: audioAsset,
                    autoPlay: true,
                    showSlot: true,
                    unrelated: 1
                })
            );
            expect(slot.asset).toBe(audioAsset.id);
            expect(playSpy).toHaveBeenCalledTimes(1);
            expect(invalidateSpy).toHaveBeenCalled();

            // Changing autoPlay post-mount emits a dev warnOnce (only once per slot key)
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await t.render(
                createElement(SoundHarness, {
                    asset: audioAsset,
                    autoPlay: false,
                    showSlot: true,
                    unrelated: 1
                })
            );
            expect(warnSpy).toHaveBeenCalledTimes(1);
            expect(warnSpy.mock.calls[0]?.[0]).toContain('autoPlay');
            expect(slot.autoPlay).toBe(false);

            // Toggling autoPlay again does not spam console.warn (warnOnce)
            await t.render(
                createElement(SoundHarness, {
                    asset: audioAsset,
                    autoPlay: true,
                    showSlot: true,
                    unrelated: 1
                })
            );
            expect(warnSpy).toHaveBeenCalledTimes(1);
            expect(slot.autoPlay).toBe(true);

            // Removing <Sound.Slot> calls removeSlot and cleans up
            const removeSlotSpy = vi.spyOn(sound, 'removeSlot');
            const stopSpy = vi.spyOn(slot, 'stop');
            await t.render(
                createElement(SoundHarness, {
                    asset: audioAsset,
                    autoPlay: true,
                    showSlot: false,
                    unrelated: 1
                })
            );
            expect(stopSpy).toHaveBeenCalled();
            expect(removeSlotSpy).toHaveBeenCalledWith('sfx');
            expect(sound.slot('sfx')).toBeFalsy();

            await t.unmount();
        });

        it('uses the new overlap setting when updating the timing of existing sound instances', async () => {
            const t = createTestRoot({ strictMode });
            const ref = { current: null as SoundSlot | null };
            const draw = (overlap: boolean, startTime: number, duration: number) =>
                t.render(
                    <Entity>
                        <Sound>
                            <Sound.Slot
                                name="sfx"
                                asset={154}
                                ref={ref}
                                overlap={overlap}
                                startTime={startTime}
                                duration={duration}
                            />
                        </Sound>
                    </Entity>
                );

            await draw(true, 1, 2);
            const instance = ref.current!.play()!;
            const setDuration = vi.spyOn(instance, 'duration', 'set');
            await draw(false, 3, 4);
            expect(instance.startTime).toBe(3);
            expect(setDuration).toHaveBeenCalledWith(4);
            await draw(true, 5, 6);
            expect(instance.startTime).toBe(3);
            expect(setDuration).toHaveBeenCalledTimes(1);
            await t.unmount();
        });

        it('renaming <Sound.Slot name="a" /> -> <Sound.Slot name="b" /> cleans up "a", creates "b", and updates ref to the new slot', async () => {
            const t = createTestRoot({ strictMode });
            const soundRef = { current: null as SoundComponent | null };
            const slotRef = { current: null as SoundSlot | null };

            function RenameSlot({ name, volume }: { name: string; volume: number }) {
                return createElement(
                    Entity,
                    { name: 'renamer' },
                    createElement(
                        Sound,
                        { ref: soundRef },
                        createElement(Sound.Slot, { name, volume, loop: true, ref: slotRef })
                    )
                );
            }

            await t.render(createElement(RenameSlot, { name: 'a', volume: 0.5 }));
            const sound = soundRef.current!;
            const slotA = sound.slot('a');
            expect(slotA).toBeTruthy();
            expect(slotRef.current).toBe(slotA);
            expect(slotA?.volume).toBeCloseTo(0.5);
            expect(sound.slot('b')).toBeFalsy();

            const removeSlotSpy = vi.spyOn(sound, 'removeSlot');
            await t.render(createElement(RenameSlot, { name: 'b', volume: 0.9 }));

            expect(removeSlotSpy).toHaveBeenCalledWith('a');
            expect(sound.slot('a')).toBeFalsy();
            const slotB = sound.slot('b');
            expect(slotB).toBeTruthy();
            expect(slotB?.volume).toBeCloseTo(0.9);
            expect(slotB?.loop).toBe(true);
            // Ref must track the newly created slot "b", not stay pointing at detached slot "a"
            expect(slotRef.current).toBe(slotB);

            await t.unmount();
        });
    });

    // -------------------------------------------------------------------------
    // 2. <Sprite> + <Sprite.Clip> edge cases
    // -------------------------------------------------------------------------
    describe('<Sprite> + <Sprite.Clip>', () => {
        it('updates fps/loop, accepts spriteAsset as Asset vs number, renames clips, and cleans up via removeClip + _destroy without leaking', async () => {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const spriteRef = { current: null as SpriteComponent | null };
            const clipRef = { current: null as SpriteAnimationClip | null };

            const spriteAssetA = new Asset('hero-idle', 'sprite');
            const spriteAssetB = new Asset('hero-run', 'sprite');
            t.app.assets.add(spriteAssetA);
            t.app.assets.add(spriteAssetB);

            function SpriteHarness({
                name,
                fps,
                loop,
                spriteAsset,
                showClip,
                unrelated
            }: {
                name: string;
                fps?: number;
                loop?: boolean;
                spriteAsset?: Asset | number | null;
                showClip: boolean;
                unrelated: number;
            }) {
                void unrelated;
                return createElement(
                    Entity,
                    { name: 'sprite-host' },
                    createElement(
                        Sprite,
                        { type: 'animated', ref: spriteRef },
                        showClip
                            ? createElement(Sprite.Clip, {
                                  name,
                                  fps,
                                  loop,
                                  spriteAsset,
                                  ref: clipRef
                              })
                            : null
                    )
                );
            }

            await t.render(
                createElement(SpriteHarness, {
                    name: 'idle',
                    fps: 12,
                    loop: false,
                    spriteAsset: spriteAssetA,
                    showClip: true,
                    unrelated: 0
                })
            );

            const sprite = spriteRef.current!;
            expect(sprite).toBeDefined();
            expect(clipRef.current).toBe(sprite.clip('idle'));
            expect(clipRef.current?.fps).toBe(12);
            expect(clipRef.current?.loop).toBe(false);
            expect(clipRef.current?.spriteAsset).toBe(spriteAssetA.id);

            // Unrelated re-render causes 0 demand wakeups
            const invalidateSpy = vi.spyOn(t.container.scheduler, 'invalidate');
            await t.render(
                createElement(SpriteHarness, {
                    name: 'idle',
                    fps: 12,
                    loop: false,
                    spriteAsset: spriteAssetA,
                    showClip: true,
                    unrelated: 1
                })
            );
            expect(invalidateSpy).not.toHaveBeenCalled();

            // Update fps, loop, and switch spriteAsset from Asset instance to numeric ID
            await t.render(
                createElement(SpriteHarness, {
                    name: 'idle',
                    fps: 24,
                    loop: true,
                    spriteAsset: spriteAssetB.id,
                    showClip: true,
                    unrelated: 1
                })
            );
            expect(clipRef.current?.fps).toBe(24);
            expect(clipRef.current?.loop).toBe(true);
            expect(clipRef.current?.spriteAsset).toBe(spriteAssetB.id);

            // Rename clip "idle" -> "run": cleans up "idle" (including _destroy) and creates "run"
            const idleClip = sprite.clip('idle') as SpriteAnimationClip & { _destroy?: () => void };
            const idleDestroySpy = vi.spyOn(idleClip as { _destroy: () => void }, '_destroy');
            const removeClipSpy = vi.spyOn(sprite, 'removeClip');

            await t.render(
                createElement(SpriteHarness, {
                    name: 'run',
                    fps: 30,
                    loop: true,
                    spriteAsset: spriteAssetB,
                    showClip: true,
                    unrelated: 1
                })
            );

            expect(idleDestroySpy).toHaveBeenCalled();
            expect(removeClipSpy).toHaveBeenCalledWith('idle');
            expect(sprite.clip('idle')).toBeFalsy();
            const runClip = sprite.clip('run') as SpriteAnimationClip & { _destroy?: () => void };
            expect(runClip).toBeTruthy();
            expect(runClip.fps).toBe(30);
            expect(runClip.spriteAsset).toBe(spriteAssetB.id);
            // Ref must update to the new "run" clip rather than staying stale on destroyed "idle"
            expect(clipRef.current).toBe(runClip);

            // Unmounting clip cleans up via stop + _destroy + removeClip without leaking
            const runStopSpy = vi.spyOn(runClip, 'stop');
            const runDestroySpy = vi.spyOn(runClip as { _destroy: () => void }, '_destroy');
            removeClipSpy.mockClear();

            await t.render(
                createElement(SpriteHarness, {
                    name: 'run',
                    fps: 30,
                    loop: true,
                    spriteAsset: spriteAssetB,
                    showClip: false,
                    unrelated: 1
                })
            );

            expect(runStopSpy).toHaveBeenCalled();
            expect(runDestroySpy).toHaveBeenCalled();
            expect(removeClipSpy).toHaveBeenCalledWith('run');
            expect(sprite.clip('run')).toBeFalsy();
            expect(Object.keys(sprite.clips)).toHaveLength(0);

            await t.unmount();
        });
    });

    // -------------------------------------------------------------------------
    // 3. <Anim> + <Anim.Layer> + <Anim.Clip> edge cases
    // -------------------------------------------------------------------------
    describe('<Anim> + <Anim.Layer> + <Anim.Clip>', () => {
        it('supports multiple layers (Base + UpperBody with mask/weight), sibling and nested clips, late-loading Asset track, and clean UpperBody unmount without destroying Base', async () => {
            const t = createTestRoot({ strictMode });
            const animRef = { current: null as AnimComponent | null };
            const baseLayerRef = { current: null as AnimComponentLayer | null };
            const upperLayerRef = { current: null as AnimComponentLayer | null };

            const walkTrack = new AnimTrack('walk', 1, [], [], []);
            const waveTrack = new AnimTrack('wave', 1, [], [], []);
            const idleTrack = new AnimTrack('idle', 1, [], [], []);

            // Unloaded animation Asset that will fire 'load' later
            const lazyAsset = new Asset('lazy-wave', 'animation');
            t.app.assets.add(lazyAsset);

            const upperMask = { Spine: { children: true, value: true } };

            function AnimHarness({
                showUpper,
                upperWeight,
                clipTrack
            }: {
                showUpper: boolean;
                upperWeight: number;
                clipTrack: AnimTrack | Asset | null;
            }) {
                return createElement(
                    Entity,
                    { name: 'character' },
                    createElement(
                        Anim,
                        { activate: false, ref: animRef },
                        createElement(Anim.Layer, { name: 'Base', weight: 1, ref: baseLayerRef }),
                        // Sibling <Anim.Clip> directly under <Anim> targeting Base
                        createElement(Anim.Clip, {
                            name: 'Walk',
                            track: walkTrack,
                            layer: 'Base',
                            speed: 1.2,
                            loop: true
                        }),
                        createElement(Anim.Clip, { name: 'Idle', track: idleTrack, speed: 1, loop: true }),
                        showUpper
                            ? createElement(
                                  Anim.Layer,
                                  {
                                      name: 'UpperBody',
                                      weight: upperWeight,
                                      mask: upperMask,
                                      blendType: 'OVERWRITE',
                                      activeState: 'Wave',
                                      ref: upperLayerRef
                                  },
                                  // Nested <Anim.Clip> directly inside <Anim.Layer> with unloaded Asset
                                  createElement(Anim.Clip, {
                                      name: 'Wave',
                                      track: clipTrack,
                                      speed: 0.8,
                                      loop: false
                                  })
                              )
                            : null
                    )
                );
            }

            await t.render(
                createElement(AnimHarness, {
                    showUpper: true,
                    upperWeight: 0.65,
                    clipTrack: lazyAsset
                })
            );

            const anim = animRef.current!;
            expect(anim).toBeDefined();
            expect(anim.baseLayer).toBe(baseLayerRef.current);
            expect(anim.findLayer('Base')).toBe(baseLayerRef.current);
            expect(anim.findLayer('UpperBody')).toBe(upperLayerRef.current);
            expect(upperLayerRef.current?.weight).toBeCloseTo(0.65);
            expect(upperLayerRef.current?.mask).toEqual(upperMask);
            expect(anim.baseLayer?.states).toContain('Walk');
            expect(anim.baseLayer?.states).toContain('Idle');

            // Unloaded Asset has not assigned 'Wave' yet
            expect(upperLayerRef.current?.states).not.toContain('Wave');

            // Fire 'load' on the unloaded animation Asset -> assigns track onto UpperBody layer
            const assignSpy = vi.spyOn(upperLayerRef.current!, 'assignAnimation');
            lazyAsset.resource = waveTrack;
            lazyAsset.loaded = true;
            lazyAsset.fire('load', lazyAsset);

            expect(assignSpy).toHaveBeenCalledWith('Wave', waveTrack, 0.8, false);
            expect(upperLayerRef.current?.states).toContain('Wave');

            // Update weight on UpperBody layer
            await t.render(
                createElement(AnimHarness, {
                    showUpper: true,
                    upperWeight: 0.25,
                    clipTrack: lazyAsset
                })
            );
            expect(upperLayerRef.current?.weight).toBeCloseTo(0.25);

            // Unmounting UpperBody removes it cleanly without destroying Base or Base's clips
            await t.render(
                createElement(AnimHarness, {
                    showUpper: false,
                    upperWeight: 0.25,
                    clipTrack: lazyAsset
                })
            );

            expect(anim.findLayer('UpperBody')).toBeNull();
            expect(anim.baseLayer).toBe(baseLayerRef.current);
            expect(anim.findLayer('Base')).toBe(baseLayerRef.current);
            expect(anim.baseLayer?.states).toContain('Walk');
            expect(anim.baseLayer?.states).toContain('Idle');

            await t.unmount();
        });

        it('cancels pending Asset load listener when <Anim.Clip> unmounts before asset finishes loading', async () => {
            const t = createTestRoot({ strictMode });
            const animRef = { current: null as AnimComponent | null };
            const pendingAsset = new Asset('late-track', 'animation');
            const lateTrack = new AnimTrack('late', 1, [], [], []);
            t.app.assets.add(pendingAsset);

            function ClipMount({ mounted }: { mounted: boolean }) {
                return createElement(
                    Entity,
                    { name: 'cancel-anim' },
                    createElement(
                        Anim,
                        { activate: false, ref: animRef },
                        createElement(Anim.Layer, { name: 'Base', weight: 1 }),
                        mounted ? createElement(Anim.Clip, { name: 'Late', track: pendingAsset, layer: 'Base' }) : null
                    )
                );
            }

            await t.render(createElement(ClipMount, { mounted: true }));
            const baseLayer = animRef.current!.baseLayer!;
            const assignSpy = vi.spyOn(baseLayer, 'assignAnimation');

            // Unmount clip BEFORE 'load' fires
            await t.render(createElement(ClipMount, { mounted: false }));

            pendingAsset.resource = lateTrack;
            pendingAsset.loaded = true;
            pendingAsset.fire('load', pendingAsset);

            expect(assignSpy).not.toHaveBeenCalled();

            await t.unmount();
        });

        it('mounts <Anim.Layer name="UpperBody"> before a Base <Anim.Clip> without hijacking Base or wiping UpperBody', async () => {
            const t = createTestRoot({ strictMode });
            const animRef = { current: null as AnimComponent | null };
            const walkTrack = new AnimTrack('walk', 1, [], [], []);
            const waveTrack = new AnimTrack('wave', 1, [], [], []);

            await t.render(
                createElement(
                    Entity,
                    { name: 'layer-order-char' },
                    createElement(
                        Anim,
                        { activate: false, ref: animRef },
                        createElement(
                            Anim.Layer,
                            { name: 'UpperBody', weight: 0.5, mask: { Spine: true } },
                            createElement(Anim.Clip, { name: 'Wave', track: waveTrack })
                        ),
                        createElement(Anim.Clip, { name: 'Walk', track: walkTrack, layer: 'Base' })
                    )
                )
            );

            const anim = animRef.current!;
            const baseLayer = anim.findLayer('Base');
            const upperLayer = anim.findLayer('UpperBody');

            expect(baseLayer).not.toBeNull();
            expect(upperLayer).not.toBeNull();
            expect(baseLayer).not.toBe(upperLayer);
            expect(baseLayer?.states).toContain('Walk');
            expect(upperLayer?.states).toContain('Wave');
            expect(upperLayer?.states).not.toContain('Walk');

            await t.unmount();
        });
    });

    // -------------------------------------------------------------------------
    // 4. <Script> edge cases
    // -------------------------------------------------------------------------
    describe('<Script>', () => {
        it('merges attributes with explicit props, restores class default when removing an attribute, sees sibling <Camera> and <Light> in constructor, swaps ScriptA -> ScriptB cleanly, and restores enabled=true on removal', async () => {
            const t = createTestRoot({ strictMode });
            const events: string[] = [];

            let seenCameraInCtor: CameraComponent | undefined;
            let seenLightInCtor: LightComponent | undefined;

            class ScriptA extends PcScript {
                static scriptName = 'scriptA';
                speed = 42;
                label = 'default-label';
                tag = 'default-tag';
                constructor(args: { app: typeof t.app; entity: PcEntity }) {
                    super(args);
                    seenCameraInCtor = this.entity.camera;
                    seenLightInCtor = this.entity.light;
                }
                initialize(): void {
                    events.push('A:init');
                    this.on('destroy', () => {
                        events.push('A:destroy');
                    });
                }
            }

            class ScriptB extends PcScript {
                static scriptName = 'scriptB';
                power = 100;
                initialize(): void {
                    events.push('B:init');
                    this.on('destroy', () => {
                        events.push('B:destroy');
                    });
                }
            }

            const camRef = { current: null as CameraComponent | null };
            const lightRef = { current: null as LightComponent | null };
            const scriptRef = { current: null as ScriptA | ScriptB | null };

            function ScriptRig({
                which,
                attrs,
                explicitSpeed,
                enabled
            }: {
                which: 'A' | 'B';
                attrs?: Record<string, unknown>;
                explicitSpeed?: number;
                enabled?: boolean;
            }) {
                return createElement(
                    Entity,
                    { name: 'script-entity' },
                    // <Script> placed BEFORE both <Camera> and <Light>
                    which === 'A'
                        ? createElement(Script, {
                              script: ScriptA,
                              attributes: attrs,
                              speed: explicitSpeed,
                              enabled,
                              ref: scriptRef
                          })
                        : createElement(Script, {
                              script: ScriptB,
                              attributes: attrs,
                              enabled,
                              ref: scriptRef
                          }),
                    createElement(Camera, { fov: 60, ref: camRef }),
                    createElement(Light, { type: 'point', intensity: 2, ref: lightRef })
                );
            }

            // 1. Mount ScriptA disabled with attributes + explicit override, BEFORE <Camera> and <Light>
            await t.render(
                createElement(ScriptRig, {
                    which: 'A',
                    attrs: { speed: 10, label: 'custom-label', tag: 'from-attrs' },
                    explicitSpeed: 99,
                    enabled: false
                })
            );

            const entity = t.app.root.findByName('script-entity') as PcEntity;
            const instA = entity.script?.get('scriptA') as ScriptA | undefined;
            expect(instA).toBeInstanceOf(ScriptA);
            expect(seenCameraInCtor).toBe(camRef.current);
            expect(seenLightInCtor).toBe(lightRef.current);
            // Explicit prop wins over attributes
            expect(instA!.speed).toBe(99);
            expect(instA!.label).toBe('custom-label');
            expect(instA!.tag).toBe('from-attrs');
            expect(instA!.enabled).toBe(false);
            expect(events.filter((e) => e === 'A:init')).toHaveLength(0);

            // 2. Remove `enabled={false}` -> restores `true` and initializes; remove `label` from attributes -> restores class default
            await t.render(
                createElement(ScriptRig, {
                    which: 'A',
                    attrs: { speed: 10, tag: 'from-attrs' },
                    explicitSpeed: 99,
                    enabled: undefined
                })
            );
            expect(instA!.enabled).toBe(true);
            expect(instA!.label).toBe('default-label');
            expect(instA!.tag).toBe('from-attrs');
            expect(events).toContain('A:init');

            // 3. Swap script={ScriptA} -> script={ScriptB}: destroys ScriptA cleanly and mounts ScriptB
            await t.render(
                createElement(ScriptRig, {
                    which: 'B',
                    attrs: { power: 250 }
                })
            );

            expect(events).toContain('A:destroy');
            expect(entity.script?.get('scriptA')).toBeNull();
            const instB = entity.script?.get('scriptB') as ScriptB | undefined;
            expect(instB).toBeInstanceOf(ScriptB);
            expect(instB!.power).toBe(250);
            expect(instB!.enabled).toBe(true);
            expect(events).toContain('B:init');
            // Ref must point to the newly mounted ScriptB instance, not the destroyed ScriptA
            expect(scriptRef.current).toBe(instB);

            await t.unmount();
            expect(events).toContain('B:destroy');
        });
    });

    // -------------------------------------------------------------------------
    // 5. <Scene>, <Sky>, <Fog>, <Environment> edge cases
    // -------------------------------------------------------------------------
    describe('<Scene>, <Sky>, <Fog>, <Environment>', () => {
        it('<Scene> coerces ambientLight hex and skyboxRotation Euler Vec3, and restores originals on prop removal', async () => {
            const t = createTestRoot({ strictMode });
            const origAmbient = t.app.scene.ambientLight.clone();
            const origRot = t.app.scene.skyboxRotation.clone();

            const expectedColor = new Color();
            expectedColor.fromString('#336699');
            const expectedQuat = new Quat().setFromEulerAngles(0, 90, 0);

            await t.render(
                createElement(Scene, {
                    ambientLight: '#336699',
                    skyboxRotation: [0, 90, 0]
                })
            );

            expect(t.app.scene.ambientLight.r).toBeCloseTo(expectedColor.r, 4);
            expect(t.app.scene.ambientLight.g).toBeCloseTo(expectedColor.g, 4);
            expect(t.app.scene.ambientLight.b).toBeCloseTo(expectedColor.b, 4);
            expect(t.app.scene.skyboxRotation.equals(expectedQuat)).toBe(true);

            // Remove ambientLight and skyboxRotation individually -> restores original values
            await t.render(createElement(Scene, {}));

            expect(t.app.scene.ambientLight.r).toBeCloseTo(origAmbient.r, 4);
            expect(t.app.scene.ambientLight.g).toBeCloseTo(origAmbient.g, 4);
            expect(t.app.scene.ambientLight.b).toBeCloseTo(origAmbient.b, 4);
            expect(t.app.scene.skyboxRotation.equals(origRot)).toBe(true);

            await t.unmount();
        });

        it('<Sky> supports position, rotation, scalar & tuple scale, restores sky.node defaults on prop removal, and respects frameloop="demand"', async () => {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const origPos = t.app.scene.sky.node.getLocalPosition().clone();
            const origRot = t.app.scene.sky.node.getLocalEulerAngles().clone();
            const origScale = t.app.scene.sky.node.getLocalScale().clone();

            function SkyRig({
                position,
                rotation,
                scale,
                unrelated
            }: {
                position?: readonly [number, number, number];
                rotation?: readonly [number, number, number];
                scale?: number | readonly [number, number, number];
                unrelated: number;
            }) {
                void unrelated;
                return createElement(Sky, {
                    type: 'box',
                    position,
                    rotation,
                    scale
                });
            }

            // Scalar scale={50} + position + rotation
            await t.render(
                createElement(SkyRig, {
                    position: [1, 2, 3],
                    rotation: [0, 45, 0],
                    scale: 50,
                    unrelated: 0
                })
            );

            expect(t.app.scene.sky.node.getLocalPosition().equals(new Vec3(1, 2, 3))).toBe(true);
            expect(t.app.scene.sky.node.getLocalEulerAngles().y).toBeCloseTo(45, 3);
            expect(t.app.scene.sky.node.getLocalScale().equals(new Vec3(50, 50, 50))).toBe(true);

            // No-op re-render with fresh inline tuples does NOT wake frameloop="demand"
            const invalidateSpy = vi.spyOn(t.container.scheduler, 'invalidate');
            await t.render(
                createElement(SkyRig, {
                    position: [1, 2, 3],
                    rotation: [0, 45, 0],
                    scale: 50,
                    unrelated: 1
                })
            );
            expect(invalidateSpy).not.toHaveBeenCalled();

            // Update to tuple scale={[10, 20, 30]} DOES wake frameloop="demand"
            await t.render(
                createElement(SkyRig, {
                    position: [1, 2, 3],
                    rotation: [0, 45, 0],
                    scale: [10, 20, 30],
                    unrelated: 1
                })
            );
            expect(t.app.scene.sky.node.getLocalScale().equals(new Vec3(10, 20, 30))).toBe(true);
            expect(invalidateSpy).toHaveBeenCalledTimes(1);

            // Another no-op re-render with identical tuple scale does NOT wake demand loop
            invalidateSpy.mockClear();
            await t.render(
                createElement(SkyRig, {
                    position: [1, 2, 3],
                    rotation: [0, 45, 0],
                    scale: [10, 20, 30],
                    unrelated: 2
                })
            );
            expect(invalidateSpy).not.toHaveBeenCalled();

            // Removing position and scale restores sky.node defaults (and wakes demand loop)
            await t.render(
                createElement(SkyRig, {
                    rotation: [0, 45, 0],
                    unrelated: 2
                })
            );
            expect(invalidateSpy).toHaveBeenCalledTimes(1);
            expect(t.app.scene.sky.node.getLocalPosition().equals(origPos)).toBe(true);
            expect(t.app.scene.sky.node.getLocalScale().equals(origScale)).toBe(true);

            // Unmount restores rotation as well
            await t.render(null);
            expect(t.app.scene.sky.node.getLocalEulerAngles().y).toBeCloseTo(origRot.y, 3);

            await t.unmount();
        });

        it('<Fog> coerces color and restores type, color, start, end individually on prop removal', async () => {
            const t = createTestRoot({ strictMode });
            const origType = t.app.scene.fog.type;
            const origColor = t.app.scene.fog.color.clone();
            const origStart = t.app.scene.fog.start;
            const origEnd = t.app.scene.fog.end;

            const expectedColor = new Color();
            expectedColor.fromString('#ff00aa');

            await t.render(
                createElement(Fog, {
                    color: '#ff00aa',
                    type: 'linear',
                    start: 10,
                    end: 100
                })
            );

            expect(t.app.scene.fog.type).toBe('linear');
            expect(t.app.scene.fog.color.r).toBeCloseTo(expectedColor.r, 4);
            expect(t.app.scene.fog.color.g).toBeCloseTo(expectedColor.g, 4);
            expect(t.app.scene.fog.color.b).toBeCloseTo(expectedColor.b, 4);
            expect(t.app.scene.fog.start).toBe(10);
            expect(t.app.scene.fog.end).toBe(100);

            // Remove start -> restores origStart, others intact
            await t.render(
                createElement(Fog, {
                    color: '#ff00aa',
                    type: 'linear',
                    end: 100
                })
            );
            expect(t.app.scene.fog.start).toBe(origStart);
            expect(t.app.scene.fog.end).toBe(100);
            expect(t.app.scene.fog.type).toBe('linear');

            // Remove end -> restores origEnd
            await t.render(
                createElement(Fog, {
                    color: '#ff00aa',
                    type: 'linear'
                })
            );
            expect(t.app.scene.fog.end).toBe(origEnd);

            // Remove color -> restores origColor
            await t.render(
                createElement(Fog, {
                    type: 'linear'
                })
            );
            expect(t.app.scene.fog.color.r).toBeCloseTo(origColor.r, 4);
            expect(t.app.scene.fog.color.g).toBeCloseTo(origColor.g, 4);
            expect(t.app.scene.fog.color.b).toBeCloseTo(origColor.b, 4);

            // Remove type -> restores origType
            await t.render(createElement(Fog, {}));
            expect(t.app.scene.fog.type).toBe(origType);

            await t.unmount();
        });

        it('<Environment> toggles showSkybox={false} -> {true} -> unmount restoring all baselines, and coexists with <Scene exposure={1.5} /> without singleton collision', async () => {
            const t = createTestRoot({ strictMode });
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

            const origSkyEnabled = t.app.scene.sky.enabled;
            const origEnvAtlas = t.app.scene.envAtlas;
            const origSkybox = t.app.scene.skybox;
            const origExposure = t.app.scene.exposure;
            const origIntensity = t.app.scene.skyboxIntensity;

            const envAtlasTex = new Texture(t.app.graphicsDevice, { width: 4, height: 4 });
            const skyboxTex = new Texture(t.app.graphicsDevice, { width: 4, height: 4, cubemap: true });

            const sceneRef = { current: null as PcScene | null };

            function EnvHarness({ showEnv, showSkybox }: { showEnv: boolean; showSkybox: boolean }) {
                return createElement(
                    Entity,
                    { name: 'scene-env-root' },
                    createElement(Scene, { exposure: 1.5, ref: sceneRef }),
                    showEnv
                        ? createElement(Environment, {
                              envAtlas: envAtlasTex,
                              skybox: skyboxTex,
                              showSkybox,
                              skyboxIntensity: 2.25
                          })
                        : null
                );
            }

            // Mount alongside <Scene exposure={1.5} /> with showSkybox={false}
            await t.render(createElement(EnvHarness, { showEnv: true, showSkybox: false }));

            // No singleton collision warning!
            expect(warnSpy).not.toHaveBeenCalled();
            expect(sceneRef.current).toBe(t.app.scene);
            expect(t.app.scene.exposure).toBe(1.5);
            expect(t.app.scene.envAtlas).toBe(envAtlasTex);
            expect(t.app.scene.skybox).toBeNull();
            expect(t.app.scene.sky.enabled).toBe(false);
            expect(t.app.scene.skyboxIntensity).toBe(2.25);

            // Flip showSkybox={true}
            await t.render(createElement(EnvHarness, { showEnv: true, showSkybox: true }));
            expect(t.app.scene.skybox).toBe(skyboxTex);
            expect(t.app.scene.sky.enabled).toBe(true);

            // Unmount <Environment> alone -> restores envAtlas, skybox, sky.enabled, skyboxIntensity while <Scene exposure={1.5} /> stays intact
            await t.render(createElement(EnvHarness, { showEnv: false, showSkybox: true }));
            expect(t.app.scene.sky.enabled).toBe(origSkyEnabled);
            expect(t.app.scene.envAtlas).toBe(origEnvAtlas);
            expect(t.app.scene.skybox).toBe(origSkybox);
            expect(t.app.scene.skyboxIntensity).toBe(origIntensity);
            expect(t.app.scene.exposure).toBe(1.5);

            // Unmount <Scene> too -> restores exposure
            await t.render(null);
            expect(t.app.scene.exposure).toBe(origExposure);

            // Also test <Environment exposure={2.5} /> standalone restore on unmount
            await t.render(
                createElement(Environment, {
                    envAtlas: envAtlasTex,
                    skybox: skyboxTex,
                    showSkybox: false,
                    exposure: 2.5,
                    skyboxIntensity: 3.5
                })
            );
            expect(t.app.scene.exposure).toBe(2.5);
            expect(t.app.scene.skyboxIntensity).toBe(3.5);
            expect(t.app.scene.sky.enabled).toBe(false);

            await t.render(null);
            expect(t.app.scene.exposure).toBe(origExposure);
            expect(t.app.scene.skyboxIntensity).toBe(origIntensity);
            expect(t.app.scene.sky.enabled).toBe(origSkyEnabled);
            expect(t.app.scene.envAtlas).toBe(origEnvAtlas);
            expect(t.app.scene.skybox).toBe(origSkybox);

            envAtlasTex.destroy();
            skyboxTex.destroy();
            await t.unmount();
        });

        it('<Environment> does not clobber script-mutated app.scene.exposure or wake demand frameloop on no-op re-render', async () => {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const envAtlasTex = new Texture(t.app.graphicsDevice, { width: 4, height: 4 });

            function EnvRig({ exposure, unrelated }: { exposure: number; unrelated: number }) {
                void unrelated;
                return createElement(Environment, {
                    envAtlas: envAtlasTex,
                    exposure
                });
            }

            await t.render(createElement(EnvRig, { exposure: 1.5, unrelated: 0 }));
            expect(t.app.scene.exposure).toBe(1.5);

            // Simulate a runtime script animating scene.exposure
            t.app.scene.exposure = 2.75;

            const invalidateSpy = vi.spyOn(t.container.scheduler, 'invalidate');
            // Parent re-renders with identical exposure prop -> must NOT clobber script-animated value or wake demand loop
            await t.render(createElement(EnvRig, { exposure: 1.5, unrelated: 1 }));
            expect(t.app.scene.exposure).toBe(2.75);
            expect(invalidateSpy).not.toHaveBeenCalled();

            envAtlasTex.destroy();
            await t.unmount();
        });
    });

    // -------------------------------------------------------------------------
    // 6. <StandardMaterial>, <ShaderMaterial>, useMaterial, useShaderMaterial
    // -------------------------------------------------------------------------
    describe('Materials (<StandardMaterial>, <ShaderMaterial>, useMaterial, useShaderMaterial)', () => {
        it('enforces useMetalness auto-default, explicit override, restoration on removal, diffuse/diffuseMap/diffuseMapOffset restoration, and 0 demand wakeups on no-op useMaterial re-render', async () => {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const diffuseTex = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });
            const diffuseAsset = new Asset('diff', 'texture', { url: 'diff.png' });
            diffuseAsset.resource = diffuseTex;

            const metalTex = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });

            const declRef = { current: null as PcStandardMaterial | null };
            const declExplicitFalseRef = { current: null as PcStandardMaterial | null };
            const declMetalMapRef = { current: null as PcStandardMaterial | null };
            const declShaderRef = { current: null as PcShaderMaterial | null };
            const captured = {
                hookMat: null as PcStandardMaterial | null,
                hookShader: null as PcShaderMaterial | null
            };

            function MaterialHarness({
                metalness,
                diffuse,
                diffuseMap,
                diffuseMapOffset,
                depthWrite,
                unrelated,
                onCapture
            }: {
                metalness?: number;
                diffuse?: string;
                diffuseMap?: Asset | Texture | null;
                diffuseMapOffset?: readonly [number, number];
                depthWrite?: boolean;
                unrelated: number;
                onCapture: (mat: PcStandardMaterial, shader: PcShaderMaterial) => void;
            }) {
                void unrelated;
                const hookMat = useMaterial({
                    diffuse,
                    diffuseMap,
                    diffuseMapOffset,
                    metalness
                });
                const hookShader = useShaderMaterial({
                    depthWrite
                });

                return createElement(
                    Entity,
                    { name: 'mat-suite' },
                    createElement(
                        Entity,
                        { name: 'm1' },
                        createElement(
                            Render,
                            { type: 'box' },
                            createElement(StandardMaterial, {
                                diffuse,
                                diffuseMap,
                                diffuseMapOffset,
                                metalness,
                                ref: declRef
                            })
                        )
                    ),
                    createElement(
                        Entity,
                        { name: 'm2' },
                        createElement(
                            Render,
                            { type: 'box' },
                            createElement(StandardMaterial, {
                                metalness: 0.8,
                                useMetalness: false,
                                ref: declExplicitFalseRef
                            })
                        )
                    ),
                    createElement(
                        Entity,
                        { name: 'm3' },
                        createElement(
                            Render,
                            { type: 'box' },
                            createElement(StandardMaterial, {
                                metalnessMap: metalTex,
                                ref: declMetalMapRef
                            })
                        )
                    ),
                    createElement(
                        Entity,
                        {
                            name: 'm4',
                            ref: () => {
                                onCapture(hookMat, hookShader);
                            }
                        },
                        createElement(Render, { type: 'box', material: hookMat })
                    ),
                    createElement(
                        Entity,
                        { name: 'm5' },
                        createElement(
                            Render,
                            { type: 'box' },
                            createElement(ShaderMaterial, {
                                depthWrite,
                                ref: declShaderRef
                            })
                        )
                    )
                );
            }

            const handleCapture = (mat: PcStandardMaterial, shader: PcShaderMaterial): void => {
                captured.hookMat = mat;
                captured.hookShader = shader;
            };

            await t.render(
                createElement(MaterialHarness, {
                    metalness: 0.8,
                    diffuse: '#ff0000',
                    diffuseMap: diffuseAsset,
                    diffuseMapOffset: [0.5, 0.5],
                    depthWrite: false,
                    unrelated: 0,
                    onCapture: handleCapture
                })
            );

            const declMat = declRef.current!;
            const hookMat = captured.hookMat!;
            const declShader = declShaderRef.current!;
            const hookShader = captured.hookShader!;

            // Auto-default useMetalness === true when metalness={0.8}
            expect(declMat.useMetalness).toBe(true);
            expect(declMat.metalness).toBe(0.8);
            expect(hookMat.useMetalness).toBe(true);
            expect(hookMat.metalness).toBe(0.8);

            // ShaderMaterial depthWrite={false}
            expect(declShader.depthWrite).toBe(false);
            expect(hookShader.depthWrite).toBe(false);

            // Explicit useMetalness={false} overrides auto-default
            expect(declExplicitFalseRef.current!.useMetalness).toBe(false);
            expect(declExplicitFalseRef.current!.metalness).toBe(0.8);

            // metalnessMap={tex} triggers useMetalness === true
            expect(declMetalMapRef.current!.useMetalness).toBe(true);
            expect(declMetalMapRef.current!.metalnessMap).toBe(metalTex);

            // diffuse, diffuseMap, diffuseMapOffset applied
            expect(declMat.diffuse.r).toBeCloseTo(1);
            expect(declMat.diffuse.g).toBeCloseTo(0);
            expect(declMat.diffuse.b).toBeCloseTo(0);
            expect(declMat.diffuseMap).toBe(diffuseTex);
            expect(declMat.diffuseMapOffset.equals(new Vec2(0.5, 0.5))).toBe(true);

            expect(hookMat.diffuse.r).toBeCloseTo(1);
            expect(hookMat.diffuse.g).toBeCloseTo(0);
            expect(hookMat.diffuse.b).toBeCloseTo(0);
            expect(hookMat.diffuseMap).toBe(diffuseTex);
            expect(hookMat.diffuseMapOffset.equals(new Vec2(0.5, 0.5))).toBe(true);

            // No-op parent re-render: useMaterial / useShaderMaterial must NOT call material.update() and must NOT wake frameloop="demand"
            const hookUpdateSpy = vi.spyOn(hookMat, 'update');
            const hookShaderUpdateSpy = vi.spyOn(hookShader, 'update');
            const declUpdateSpy = vi.spyOn(declMat, 'update');
            const invalidateSpy = vi.spyOn(t.container.scheduler, 'invalidate');

            await t.render(
                createElement(MaterialHarness, {
                    metalness: 0.8,
                    diffuse: '#ff0000',
                    diffuseMap: diffuseAsset,
                    diffuseMapOffset: [0.5, 0.5],
                    depthWrite: false,
                    unrelated: 1,
                    onCapture: handleCapture
                })
            );

            expect(hookUpdateSpy).not.toHaveBeenCalled();
            expect(hookShaderUpdateSpy).not.toHaveBeenCalled();
            expect(declUpdateSpy).not.toHaveBeenCalled();
            expect(invalidateSpy).not.toHaveBeenCalled();

            // Update diffuseMapOffset -> [0.25, 0.75]
            await t.render(
                createElement(MaterialHarness, {
                    metalness: 0.8,
                    diffuse: '#ff0000',
                    diffuseMap: diffuseAsset,
                    diffuseMapOffset: [0.25, 0.75],
                    depthWrite: false,
                    unrelated: 1,
                    onCapture: handleCapture
                })
            );
            expect(declMat.diffuseMapOffset.equals(new Vec2(0.25, 0.75))).toBe(true);
            expect(hookMat.diffuseMapOffset.equals(new Vec2(0.25, 0.75))).toBe(true);
            expect(hookUpdateSpy).toHaveBeenCalledTimes(1);

            // Remove metalness, diffuse, diffuseMap, diffuseMapOffset, depthWrite -> restores defaults
            await t.render(
                createElement(MaterialHarness, {
                    unrelated: 2,
                    onCapture: handleCapture
                })
            );

            expect(declMat.useMetalness).toBe(false);
            expect(hookMat.useMetalness).toBe(false);
            expect(declShader.depthWrite).toBe(true);
            expect(hookShader.depthWrite).toBe(true);

            expect(declMat.diffuse.r).toBeCloseTo(1);
            expect(declMat.diffuse.g).toBeCloseTo(1);
            expect(declMat.diffuse.b).toBeCloseTo(1);
            expect(hookMat.diffuse.r).toBeCloseTo(1);
            expect(hookMat.diffuse.g).toBeCloseTo(1);
            expect(hookMat.diffuse.b).toBeCloseTo(1);

            expect(declMat.diffuseMap).toBeNull();
            expect(hookMat.diffuseMap).toBeNull();

            expect(declMat.diffuseMapOffset.equals(new Vec2(0, 0))).toBe(true);
            expect(hookMat.diffuseMapOffset.equals(new Vec2(0, 0))).toBe(true);

            diffuseTex.destroy();
            metalTex.destroy();
            await t.unmount();
        });

        it('useMaterial survives StrictMode double-mount without destroying, destroys on real unmount (after microtask), and destroys once when app.destroy() precedes unmount', async () => {
            // Part A: StrictMode remount survival + real unmount microtask disposal
            {
                const t = createTestRoot({ strictMode });
                let capturedMat: PcStandardMaterial | null = null;
                const protoDestroySpy = vi.spyOn(PcStandardMaterial.prototype, 'destroy');

                function Holder({ onCapture }: { onCapture: (mat: PcStandardMaterial) => void }) {
                    const mat = useMaterial({ diffuse: '#224466', blendType: BLEND_NORMAL });
                    return createElement(
                        Entity,
                        {
                            name: 'holder',
                            ref: () => {
                                onCapture(mat);
                            }
                        },
                        createElement(Render, { type: 'box', material: mat })
                    );
                }

                await t.render(
                    createElement(Holder, {
                        onCapture: (mat) => {
                            capturedMat = mat;
                        }
                    })
                );
                // Flush microtasks after StrictMode double-mount cycle
                await Promise.resolve();
                await Promise.resolve();

                expect(capturedMat).toBeInstanceOf(PcStandardMaterial);
                // Must NOT have been destroyed during mount/StrictMode remount
                expect(protoDestroySpy).not.toHaveBeenCalled();

                // Real unmount destroys material once after microtask
                await t.render(null);
                await Promise.resolve();
                expect(protoDestroySpy).toHaveBeenCalledTimes(1);
                expect(protoDestroySpy.mock.instances[0]).toBe(capturedMat);

                await t.unmount();
            }

            // Part B: app.destroy() (graphicsDevice destroy) runs BEFORE React unmount -> zero double-destroy
            {
                const t = createTestRoot({ strictMode });
                let capturedMat: PcStandardMaterial | null = null;
                let capturedShader: PcShaderMaterial | null = null;

                const stdDestroySpy = vi.spyOn(PcStandardMaterial.prototype, 'destroy');
                const shaderDestroySpy = vi.spyOn(PcShaderMaterial.prototype, 'destroy');

                function Holder({
                    onCapture
                }: {
                    onCapture: (mat: PcStandardMaterial, shader: PcShaderMaterial) => void;
                }) {
                    const mat = useMaterial({ diffuse: '#abcdef' });
                    const shader = useShaderMaterial({ cull: CULLFACE_NONE });
                    return createElement(Entity, {
                        name: 'pre-destroy-holder',
                        ref: () => {
                            onCapture(mat, shader);
                        }
                    });
                }

                await t.render(
                    createElement(Holder, {
                        onCapture: (mat, shader) => {
                            capturedMat = mat;
                            capturedShader = shader;
                        }
                    })
                );
                await Promise.resolve();

                const stdBefore = stdDestroySpy.mock.instances.filter((i) => i === capturedMat).length;
                const shaderBefore = shaderDestroySpy.mock.instances.filter((i) => i === capturedShader).length;
                expect(stdBefore).toBe(0);
                expect(shaderBefore).toBe(0);

                // Destroy PlayCanvas app (firing graphicsDevice 'destroy') BEFORE unmounting React
                t.app.destroy();

                const stdAfterDevice = stdDestroySpy.mock.instances.filter((i) => i === capturedMat).length;
                const shaderAfterDevice = shaderDestroySpy.mock.instances.filter((i) => i === capturedShader).length;
                expect(stdAfterDevice).toBe(1);
                expect(shaderAfterDevice).toBe(1);

                // Now unmount React root + flush microtasks: must NOT double-destroy!
                await t.render(null);
                await Promise.resolve();
                await Promise.resolve();

                const stdFinal = stdDestroySpy.mock.instances.filter((i) => i === capturedMat).length;
                const shaderFinal = shaderDestroySpy.mock.instances.filter((i) => i === capturedShader).length;
                expect(stdFinal).toBe(1);
                expect(shaderFinal).toBe(1);

                t.root.unmount();
            }
        });

        it('declarative <StandardMaterial> attaches nested <Resource attach="diffuseMap" /> before batched material.update() and restores on child unmount', async () => {
            const t = createTestRoot({ strictMode });
            const matRef = { current: null as PcStandardMaterial | null };
            const texRef = { current: null as Texture | null };
            const diffuseMapAtUpdateCalls: (Texture | null)[] = [];

            const origUpdate = PcStandardMaterial.prototype.update;
            vi.spyOn(PcStandardMaterial.prototype, 'update').mockImplementation(function (this: PcStandardMaterial) {
                if (this.name === 'nested-res-mat') {
                    diffuseMapAtUpdateCalls.push(this.diffuseMap);
                }
                return origUpdate.call(this);
            });

            const disposeSpy = vi.fn();

            function NestedTextureScene({ showTex }: { showTex: boolean }) {
                return createElement(
                    Entity,
                    { name: 'mesh-box' },
                    createElement(
                        Render,
                        { type: 'box' },
                        createElement(
                            StandardMaterial,
                            { name: 'nested-res-mat', diffuse: '#ffffff', ref: matRef },
                            showTex
                                ? createElement(Resource<Texture>, {
                                      attach: 'diffuseMap',
                                      construct: (app) => new Texture(app.graphicsDevice, { width: 4, height: 4 }),
                                      dispose: (tex) => {
                                          disposeSpy(tex);
                                          tex.destroy();
                                      },
                                      ref: texRef
                                  })
                                : null
                        )
                    )
                );
            }

            await t.render(createElement(NestedTextureScene, { showTex: true }));

            expect(matRef.current).toBeInstanceOf(PcStandardMaterial);
            expect(texRef.current).toBeInstanceOf(Texture);
            expect(matRef.current!.diffuseMap).toBe(texRef.current);
            // At the time batched material.update() ran, diffuseMap was ALREADY attached!
            expect(diffuseMapAtUpdateCalls.length).toBeGreaterThanOrEqual(1);
            expect(diffuseMapAtUpdateCalls.at(-1)).toBe(texRef.current);

            // Conditionally unmount nested <Resource attach="diffuseMap" />
            diffuseMapAtUpdateCalls.length = 0;
            await t.render(createElement(NestedTextureScene, { showTex: false }));

            expect(matRef.current!.diffuseMap).toBeNull();
            expect(disposeSpy).toHaveBeenCalledTimes(1);
            // Parent StandardMaterial batched update() re-ran with diffuseMap === null
            expect(diffuseMapAtUpdateCalls).toEqual([null]);

            await t.unmount();
        });

        it('<Render> restores its default material cleanly when declarative <StandardMaterial> child is conditionally unmounted', async () => {
            const t = createTestRoot({ strictMode });
            const renderRef = { current: null as RenderComponent | null };
            const matRef = { current: null as PcStandardMaterial | null };

            function ConditionalMatBox({ customMat }: { customMat: boolean }) {
                return createElement(
                    Entity,
                    { name: 'cond-box' },
                    createElement(
                        Render,
                        { type: 'box', ref: renderRef },
                        customMat
                            ? createElement(StandardMaterial, {
                                  diffuse: '#ff0088',
                                  metalness: 0.7,
                                  ref: matRef
                              })
                            : null
                    )
                );
            }

            // Capture baseline default material first
            await t.render(createElement(ConditionalMatBox, { customMat: false }));
            const render = renderRef.current!;
            const defaultMaterial = render.material;
            expect(defaultMaterial).toBeTruthy();
            expect(render.meshInstances.length).toBeGreaterThan(0);
            expect(render.meshInstances[0].material).toBe(defaultMaterial);

            // Mount declarative <StandardMaterial> child
            await t.render(createElement(ConditionalMatBox, { customMat: true }));
            const customMaterial = matRef.current!;
            expect(customMaterial).toBeInstanceOf(PcStandardMaterial);
            expect(customMaterial).not.toBe(defaultMaterial);
            expect(render.material).toBe(customMaterial);
            expect(render.meshInstances[0].material).toBe(customMaterial);

            const customDestroySpy = vi.spyOn(PcStandardMaterial.prototype, 'destroy');

            // Conditionally unmount <StandardMaterial> child -> restores defaultMaterial on render & meshInstance
            await t.render(createElement(ConditionalMatBox, { customMat: false }));
            expect(render.material).toBe(defaultMaterial);
            expect(render.meshInstances[0].material).toBe(defaultMaterial);
            expect(customDestroySpy.mock.instances).toContain(customMaterial);

            // Also verify when mounted WITH <StandardMaterial> on frame 1 then unmounted
            await t.render(null);
            await t.render(createElement(ConditionalMatBox, { customMat: true }));
            const render2 = renderRef.current!;
            const customMat2 = matRef.current!;
            expect(render2.material).toBe(customMat2);

            await t.render(createElement(ConditionalMatBox, { customMat: false }));
            expect(render2.material).toBe(t.app.scene.defaultMaterial);
            expect(render2.meshInstances[0].material).toBe(t.app.scene.defaultMaterial);

            await t.unmount();
        });
    });

    // -------------------------------------------------------------------------
    // 7. Generic <Component> & <Resource> escape hatches
    // -------------------------------------------------------------------------
    describe('Generic <Component>, createComponent, <Resource>, and createResource escape hatches', () => {
        it('createComponent("light") and <Component type="light" /> mount, update, attach frame-1 refs, and unmount cleanly', async () => {
            const t = createTestRoot({ strictMode });
            const CustomLight = createComponent('light');
            const factoryRef = { current: null as LightComponent | null };
            const genericRef = { current: null as LightComponent | null };

            function LightEscapeHatch({
                intensity,
                color,
                mounted
            }: {
                intensity: number;
                color?: string;
                mounted: boolean;
            }) {
                return createElement(
                    Entity,
                    { name: 'escape-lights' },
                    mounted
                        ? createElement(
                              Entity,
                              { name: 'factory-light' },
                              createElement(CustomLight, {
                                  type: 'directional',
                                  intensity,
                                  color,
                                  ref: factoryRef
                              })
                          )
                        : null,
                    mounted
                        ? createElement(
                              Entity,
                              { name: 'generic-light' },
                              createElement(Component<'light'>, {
                                  type: 'light',
                                  intensity: intensity * 2,
                                  color,
                                  ref: genericRef
                              })
                          )
                        : null
                );
            }

            await t.render(createElement(LightEscapeHatch, { intensity: 1.5, color: '#00ffaa', mounted: true }));

            expect(factoryRef.current).toBeDefined();
            expect(factoryRef.current!.intensity).toBe(1.5);
            expect(factoryRef.current!.color.g).toBeCloseTo(1);
            expect(genericRef.current).toBeDefined();
            expect(genericRef.current!.intensity).toBe(3);

            // Update props
            await t.render(createElement(LightEscapeHatch, { intensity: 4, color: '#ff0000', mounted: true }));
            expect(factoryRef.current!.intensity).toBe(4);
            expect(factoryRef.current!.color.r).toBeCloseTo(1);
            expect(factoryRef.current!.color.g).toBeCloseTo(0);
            expect(genericRef.current!.intensity).toBe(8);

            // Unmount
            await t.render(createElement(LightEscapeHatch, { intensity: 4, mounted: false }));
            expect(factoryRef.current).toBeNull();
            expect(genericRef.current).toBeNull();
            expect(t.app.root.findByName('factory-light')).toBeNull();
            expect(t.app.root.findByName('generic-light')).toBeNull();

            await t.unmount();
        });

        it('createResource and <Resource construct attach dispose /> mount, update, attach frame-1 refs, invoke afterUpdate, and dispose cleanly', async () => {
            const t = createTestRoot({ strictMode });

            interface FakeGpuResource {
                label: string;
                value: number;
                updates: number;
                destroyed: boolean;
                destroy: () => void;
            }

            const factoryDispose = vi.fn();
            const factoryAfterUpdate = vi.fn((res: FakeGpuResource) => {
                res.updates++;
            });

            const CustomResource = createResource<FakeGpuResource, { label?: string; value?: number }>({
                displayName: 'CustomResource',
                descriptorKey: 'custom-resource',
                defaultAttach: 'customSlot',
                construct: () => {
                    const obj: FakeGpuResource = {
                        label: 'init',
                        value: 0,
                        updates: 0,
                        destroyed: false,
                        destroy() {
                            this.destroyed = true;
                        }
                    };
                    return obj;
                },
                afterUpdate: factoryAfterUpdate,
                dispose: (res) => {
                    factoryDispose(res);
                    res.destroy();
                }
            });

            const genericDispose = vi.fn();
            const genericDetach = vi.fn();
            const genericAttach = vi.fn((parent: unknown, res: FakeGpuResource) => {
                (parent as Record<string, unknown>).attachedByFn = res;
                return () => {
                    genericDetach(res);
                    delete (parent as Record<string, unknown>).attachedByFn;
                };
            });

            const factoryResRef = { current: null as FakeGpuResource | null };
            const genericResRef = { current: null as FakeGpuResource | null };
            const entityRef = { current: null as PcEntity | null };

            function ResourceHarness({ value, mounted }: { value: number; mounted: boolean }) {
                return createElement(
                    Entity,
                    { name: 'res-host', ref: entityRef },
                    mounted
                        ? createElement(CustomResource, {
                              label: 'alpha',
                              value,
                              ref: factoryResRef
                          })
                        : null,
                    mounted
                        ? createElement(Resource<FakeGpuResource>, {
                              construct: () => ({
                                  label: 'beta',
                                  value: 0,
                                  updates: 0,
                                  destroyed: false,
                                  destroy() {
                                      this.destroyed = true;
                                  }
                              }),
                              attach: genericAttach,
                              dispose: (res) => {
                                  genericDispose(res);
                                  res.destroy();
                              },
                              value: value * 10,
                              ref: genericResRef
                          })
                        : null
                );
            }

            await t.render(createElement(ResourceHarness, { value: 5, mounted: true }));

            const entity = entityRef.current as PcEntity & {
                customSlot?: FakeGpuResource;
                attachedByFn?: FakeGpuResource;
            };
            const resA = factoryResRef.current!;
            const resB = genericResRef.current!;

            // Frame-1 refs & attachment
            expect(resA).toBeDefined();
            expect(resA.label).toBe('alpha');
            expect(resA.value).toBe(5);
            expect(resA.updates).toBe(1);
            expect(entity.customSlot).toBe(resA);

            expect(resB).toBeDefined();
            expect(resB.label).toBe('beta');
            expect(resB.value).toBe(50);
            expect(entity.attachedByFn).toBe(resB);

            // Update props -> updates in place & triggers batched afterUpdate
            await t.render(createElement(ResourceHarness, { value: 12, mounted: true }));
            expect(resA.value).toBe(12);
            expect(resA.updates).toBe(2);
            expect(resB.value).toBe(120);

            // Unmount -> detaches cleanly & disposes once
            factoryDispose.mockClear();
            genericDispose.mockClear();
            genericDetach.mockClear();

            await t.render(createElement(ResourceHarness, { value: 12, mounted: false }));
            expect(factoryResRef.current).toBeNull();
            expect(genericResRef.current).toBeNull();
            expect(entity.customSlot).toBeUndefined();
            expect(entity.attachedByFn).toBeUndefined();
            expect(resA.destroyed).toBe(true);
            expect(resB.destroyed).toBe(true);
            expect(factoryDispose).toHaveBeenCalledTimes(1);
            expect(genericDetach).toHaveBeenCalledTimes(1);
            expect(genericDispose).toHaveBeenCalledTimes(1);

            await t.unmount();
        });
    });
});
