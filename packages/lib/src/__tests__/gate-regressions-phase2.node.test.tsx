import { AnimTrack, Entity as PcEntity, Sprite as PcSprite, Texture } from 'playcanvas';
import type {
    AnimComponent,
    ShaderMaterial as PcShaderMaterial,
    StandardMaterial as PcStandardMaterial,
    SpriteAnimationClip
} from 'playcanvas';
import { Activity, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Resource } from '../components/factory.ts';
import {
    Anim,
    Entity,
    Environment,
    Render,
    ShaderMaterial,
    Sprite,
    StandardMaterial,
    createPortal,
    useMaterial
} from '../index.ts';
import { createTestRoot } from '../testing.ts';

describe('Phase 2 Audit Gate Regressions', () => {
    it('replaces named animation layers and clips through their React keys', async () => {
        const t = createTestRoot({ strictMode: true });
        const anim = { current: null as AnimComponent | null };
        const track = new AnimTrack('wave', 1, [], [], []);
        const draw = (layer: string, clip: string) =>
            t.render(
                <Entity>
                    <Anim ref={anim} activate={false}>
                        <Anim.Layer name="Base" />
                        <Anim.Layer name={layer}>
                            <Anim.Clip name={clip} track={track} />
                        </Anim.Layer>
                    </Anim>
                </Entity>
            );
        await draw('Upper', 'Wave');
        const upper = anim.current!.findLayer('Upper')!;
        expect(upper.states).toContain('Wave');
        await draw('Upper', 'Point');
        expect(anim.current!.findLayer('Upper')).toBe(upper);
        expect(upper.states).not.toContain('Wave');
        expect(upper.states).toContain('Point');
        await draw('Arm', 'Point');
        expect(anim.current!.findLayer('Upper')).toBeNull();
        expect(anim.current!.findLayer('Arm')!.states).toContain('Point');
        await t.unmount();
    });

    it('unmounting a sibling <Anim.Clip> preserves anim.playable for remaining clips', async () => {
        const t = createTestRoot({ strictMode: true });
        const animRef = { current: null as AnimComponent | null };
        const walkTrack = new AnimTrack('walk', 1, [], [], []);
        const runTrack = new AnimTrack('run', 1, [], [], []);

        function Character({ showRun }: { showRun: boolean }) {
            return createElement(
                Entity,
                { name: 'char' },
                createElement(
                    Anim,
                    { activate: false, ref: animRef },
                    createElement(Anim.Layer, { name: 'Base' }),
                    createElement(Anim.Clip, { name: 'Walk', track: walkTrack, layer: 'Base' }),
                    showRun ? createElement(Anim.Clip, { name: 'Run', track: runTrack, layer: 'Base' }) : null
                )
            );
        }

        await t.render(createElement(Character, { showRun: true }));
        expect(animRef.current!.playable).toBe(true);

        await t.render(createElement(Character, { showRun: false }));
        expect(animRef.current!.playable).toBe(true);
        expect(animRef.current!.baseLayer?.states).toContain('Walk');
        expect(animRef.current!.baseLayer?.states).not.toContain('Run');

        await t.unmount();
    });

    it('<ShaderMaterial> with inline shaderDesc does not call clearVariants() or wake frameloop="demand" on no-op re-renders', async () => {
        const rafQueue: FrameRequestCallback[] = [];
        const origRaf = globalThis.requestAnimationFrame;
        const origCancel = globalThis.cancelAnimationFrame;
        (globalThis as unknown as { requestAnimationFrame: typeof requestAnimationFrame }).requestAnimationFrame = (
            cb: FrameRequestCallback
        ) => {
            rafQueue.push(cb);
            return rafQueue.length;
        };
        (globalThis as unknown as { cancelAnimationFrame: typeof cancelAnimationFrame }).cancelAnimationFrame = () =>
            undefined;

        try {
            const t = createTestRoot({ frameloop: 'demand', strictMode: true });
            const matRef = { current: null as PcShaderMaterial | null };

            function Scene({ tick }: { tick: number }) {
                void tick;
                return createElement(
                    Entity,
                    { name: 'shader-mesh' },
                    createElement(
                        Render,
                        { type: 'box' },
                        createElement(ShaderMaterial, {
                            shaderDesc: {
                                uniqueName: 'test-shader',
                                vertexGLSL: 'void main() {}',
                                fragmentGLSL: 'void main() {}',
                                attributes: { aPosition: 'POSITION' }
                            },
                            ref: matRef
                        })
                    )
                );
            }

            await t.render(createElement(Scene, { tick: 0 }));
            rafQueue.length = 0;

            const clearSpy = vi.spyOn(matRef.current!, 'clearVariants');
            const updateSpy = vi.spyOn(matRef.current!, 'update');

            await t.render(createElement(Scene, { tick: 1 }));
            expect(clearSpy).not.toHaveBeenCalled();
            expect(updateSpy).not.toHaveBeenCalled();
            expect(rafQueue.length).toBe(0);

            await t.unmount();
        } finally {
            (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = origRaf;
            (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame = origCancel;
        }
    });

    it('useMaterial recovers cleanly with a fresh live material across <Activity mode="hidden"> -> "visible"', async () => {
        const t = createTestRoot();
        const captured: PcStandardMaterial[] = [];

        function Box({ color, onMat }: { color: string; onMat: (m: PcStandardMaterial) => void }) {
            const mat = useMaterial({ diffuse: color });
            return createElement(
                Entity,
                {
                    name: 'act-box',
                    ref: () => {
                        onMat(mat);
                    }
                },
                createElement(Render, { type: 'box', material: mat })
            );
        }

        const pushMat = (m: PcStandardMaterial) => {
            captured.push(m);
        };

        await t.render(
            createElement(Activity, { mode: 'visible' }, createElement(Box, { color: '#ff0000', onMat: pushMat }))
        );
        const firstMat = captured.at(-1)!;
        expect(firstMat.diffuse.r).toBeCloseTo(1);

        // Hide and let deferred microtask destroy the first material
        await t.render(
            createElement(Activity, { mode: 'hidden' }, createElement(Box, { color: '#ff0000', onMat: pushMat }))
        );
        await Promise.resolve();
        await Promise.resolve();

        // Reveal with updated color -> must recover a fresh live material with the new diffuse color!
        await t.render(
            createElement(Activity, { mode: 'visible' }, createElement(Box, { color: '#0000ff', onMat: pushMat }))
        );
        const recoveredMat = captured.at(-1)!;
        expect(recoveredMat).not.toBe(firstMat);
        expect(recoveredMat.diffuse.b).toBeCloseTo(1);
        expect(recoveredMat.diffuse.r).toBeCloseTo(0);

        await t.unmount();
    });

    it('<Sprite.Clip> preserves explicit sprite when removing spriteAsset', async () => {
        const t = createTestRoot({ strictMode: true });
        const sprite = new PcSprite(t.app.graphicsDevice);
        const clipRef = { current: null as SpriteAnimationClip | null };

        function Rig({ assetId }: { assetId?: number }) {
            return createElement(
                Entity,
                { name: 'spr-host' },
                createElement(
                    Sprite,
                    { type: 'animated' },
                    createElement(Sprite.Clip, {
                        name: 'idle',
                        spriteAsset: assetId,
                        sprite,
                        ref: clipRef
                    })
                )
            );
        }

        await t.render(createElement(Rig, { assetId: 999 }));
        expect(clipRef.current!.sprite).toBe(sprite);

        await t.render(createElement(Rig, { assetId: undefined }));
        expect(clipRef.current!.sprite).toBe(sprite);

        sprite.destroy();
        await t.unmount();
    });

    it('duplicate <Environment> is orphaned cleanly without clobbering or restoring destroyed textures', async () => {
        const t = createTestRoot({ strictMode: true });
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const texA = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });
        const texB = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });

        await t.render(
            createElement(
                Entity,
                { name: 'env-dup' },
                createElement(Environment, { envAtlas: texA, exposure: 2.0 }),
                createElement(Environment, { envAtlas: texB, exposure: 9.0 })
            )
        );

        expect(t.app.scene.envAtlas).toBe(texA);
        expect(t.app.scene.exposure).toBe(2.0);
        expect(warnSpy).toHaveBeenCalled();

        warnSpy.mockRestore();
        texA.destroy();
        texB.destroy();
        await t.unmount();
    });

    it('keeps one Environment owner across portals into the same scene', async () => {
        const t = createTestRoot({ strictMode: true });
        const { scene } = t.app;
        const initialExposure = scene.exposure;
        const target = new PcEntity('portal', t.app);
        t.app.root.addChild(target);
        const atlas = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });
        const draw = (exposure?: number) =>
            t.render(
                <>
                    <Environment exposure={2} envAtlas={atlas} />
                    {exposure !== undefined && createPortal(<Environment exposure={exposure} />, target)}
                </>
            );
        await draw();
        for (const value of [9, 4, undefined]) {
            await draw(value);
            expect(scene.exposure).toBe(2);
            expect(scene.envAtlas).toBe(atlas);
        }
        await t.render(null);
        expect(scene.exposure).toBe(initialExposure);
        expect(scene.envAtlas).not.toBe(atlas);
        atlas.destroy();
        await t.unmount();
    });

    it('<Resource> cleanly detaches old slot and attaches new slot when attach prop changes post-mount', async () => {
        const t = createTestRoot({ strictMode: true });
        const matRef = { current: null as PcStandardMaterial | null };
        const tex = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });

        function TexHost({ slot }: { slot: 'diffuseMap' | 'emissiveMap' }) {
            return createElement(
                Entity,
                { name: 'res-attach' },
                createElement(
                    Render,
                    { type: 'box' },
                    createElement(
                        StandardMaterial,
                        { ref: matRef },
                        createElement(Resource, {
                            construct: () => tex,
                            dispose: () => undefined,
                            attach: slot
                        })
                    )
                )
            );
        }

        await t.render(createElement(TexHost, { slot: 'diffuseMap' }));
        expect(matRef.current!.diffuseMap).toBe(tex);
        expect(matRef.current!.emissiveMap).toBeNull();

        const material = matRef.current!;
        const update = vi.spyOn(material, 'update');
        await t.render(createElement(TexHost, { slot: 'diffuseMap' }));
        expect(update).not.toHaveBeenCalled();

        await t.render(createElement(TexHost, { slot: 'emissiveMap' }));
        expect(matRef.current).toBe(material);
        expect(matRef.current!.diffuseMap).toBeNull();
        expect(matRef.current!.emissiveMap).toBe(tex);
        expect(update).toHaveBeenCalledTimes(1);

        tex.destroy();
        await t.unmount();
    });
});
