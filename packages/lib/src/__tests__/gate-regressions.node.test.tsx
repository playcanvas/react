import { Color, Entity, Script, StandardMaterial, Vec3 } from 'playcanvas';
import type { SpriteComponent } from 'playcanvas';
import { Activity, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUpdate } from '../index.ts';
import { resetWarningsForTests } from '../props/env.ts';
import { HOST_COMPONENT, HOST_ENTITY, HOST_RESOURCE, HOST_SCRIPT } from '../reconciler/host-types.ts';
import { createTestRoot } from '../testing.ts';

function el(type: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    return createElement(type as never, props, ...(children as never[]));
}

describe('Phase 1 Audit Gate Regressions', () => {
    it('mountScriptNode coerces math/color props before initialize() and restores class defaults on prop removal', async () => {
        const t = createTestRoot({ strictMode: true });
        let seenVelocityInInit: Vec3 | null = null;
        let seenTintInInit: Color | null = null;

        class CoercedScript extends Script {
            static scriptName = 'coercedScript';
            speed = 10;
            velocity = new Vec3(0, 1, 0);
            tint = new Color(1, 1, 1, 1);

            initialize() {
                seenVelocityInInit = this.velocity.clone();
                seenTintInInit = this.tint.clone();
            }
        }

        const scriptRef = { current: null as CoercedScript | null };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'actor' },
                el(HOST_SCRIPT, {
                    __script: CoercedScript,
                    speed: 42,
                    velocity: [3, 4, 5],
                    tint: '#ff0000',
                    ref: scriptRef
                })
            )
        );

        expect(seenVelocityInInit).toBeInstanceOf(Vec3);
        expect(seenVelocityInInit!.x).toBe(3);
        expect(seenVelocityInInit!.y).toBe(4);
        expect(seenVelocityInInit!.z).toBe(5);
        expect(seenTintInInit).toBeInstanceOf(Color);
        expect(seenTintInInit!.r).toBeCloseTo(1);
        expect(seenTintInInit!.g).toBeCloseTo(0);
        expect(scriptRef.current!.speed).toBe(42);

        // Removing all initially set props restores class defaults!
        await t.render(
            el(
                HOST_ENTITY,
                { name: 'actor' },
                el(HOST_SCRIPT, {
                    __script: CoercedScript,
                    ref: scriptRef
                })
            )
        );

        expect(scriptRef.current!.speed).toBe(10);
        expect(scriptRef.current!.velocity.x).toBe(0);
        expect(scriptRef.current!.velocity.y).toBe(1);
        expect(scriptRef.current!.velocity.z).toBe(0);
        expect(scriptRef.current!.tint.r).toBeCloseTo(1);
        expect(scriptRef.current!.tint.g).toBeCloseTo(1);
        expect(scriptRef.current!.tint.b).toBeCloseTo(1);

        await t.unmount();
    });

    it('<Activity mode="hidden"> directly wrapping a <pc-script> or <pc-component> under an enabled Entity defers activation until visible', async () => {
        const t = createTestRoot({ strictMode: true });
        const initSpy = vi.fn();

        class DirectHiddenScript extends Script {
            static scriptName = 'directHiddenScript';
            initialize() {
                initSpy();
            }
        }

        function Scene({ mode }: { mode: 'hidden' | 'visible' }) {
            return el(
                HOST_ENTITY,
                { name: 'already-enabled' },
                createElement(
                    Activity,
                    { mode },
                    el(HOST_SCRIPT, { __script: DirectHiddenScript }),
                    el(HOST_COMPONENT, { __system: 'light', type: 'point' })
                )
            );
        }

        await t.render(createElement(Scene, { mode: 'hidden' }));
        const host = t.app.root.findByName('already-enabled') as Entity;
        expect(host.enabled).toBe(true);
        expect(host.light?.enabled).toBe(false);
        expect(initSpy).not.toHaveBeenCalled();

        await t.render(createElement(Scene, { mode: 'visible' }));
        expect(host.light?.enabled).toBe(true);
        expect(initSpy).toHaveBeenCalledTimes(1);

        await t.unmount();
    });

    it('removing name on <Entity name="Hero" /> restores "Untitled"', async () => {
        const t = createTestRoot({ strictMode: true });
        const entityRef = { current: null as Entity | null };

        await t.render(el(HOST_ENTITY, { name: 'Hero', ref: entityRef }));
        expect(entityRef.current!.name).toBe('Hero');

        await t.render(el(HOST_ENTITY, { ref: entityRef }));
        expect(entityRef.current!.name).toBe('Untitled');

        await t.unmount();
    });

    it('FrameLoopManager normalizes preUpdate dt to seconds and passes frame dt to preRender/postRender', async () => {
        const t = createTestRoot({ frameloop: 'manual' });
        const dts: Record<string, number> = {};

        function Listener() {
            useUpdate(
                (dt) => {
                    dts.preUpdate = dt;
                },
                0,
                'preUpdate'
            );
            useUpdate(
                (dt) => {
                    dts.update = dt;
                },
                0,
                'update'
            );
            useUpdate(
                (dt) => {
                    dts.preRender = dt;
                },
                0,
                'preRender'
            );
            useUpdate(
                (dt) => {
                    dts.postRender = dt;
                },
                0,
                'postRender'
            );
            return null;
        }

        await t.render(createElement(Listener));
        t.stepFrame(0.025, true);

        expect(dts.preUpdate).toBeCloseTo(0.025, 5);
        expect(dts.update).toBeCloseTo(0.025, 5);
        expect(dts.preRender).toBeCloseTo(0.025, 5);
        expect(dts.postRender).toBeCloseTo(0.025, 5);

        await t.unmount();
    });

    it('StandardMaterial *MapOffset / *MapTiling and diffuseTransmissionColor write via copyOnSet without error', async () => {
        const t = createTestRoot({ strictMode: true });
        const matRef = { current: null as StandardMaterial | null };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'mesh' },
                el(
                    HOST_COMPONENT,
                    { __system: 'render', type: 'box' },
                    el(HOST_RESOURCE, {
                        __descriptorKey: 'standardmaterial',
                        __construct: () => new StandardMaterial(),
                        __dispose: (m: StandardMaterial) => m.destroy(),
                        __attach: 'material',
                        diffuseMapOffset: [0.25, 0.5],
                        normalMapTiling: [2, 3],
                        diffuseTransmissionColor: '#336699',
                        ref: matRef
                    })
                )
            )
        );

        expect(matRef.current!.diffuseMapOffset.x).toBeCloseTo(0.25);
        expect(matRef.current!.diffuseMapOffset.y).toBeCloseTo(0.5);
        expect(matRef.current!.normalMapTiling.x).toBeCloseTo(2);
        expect(matRef.current!.normalMapTiling.y).toBeCloseTo(3);
        expect(matRef.current!.diffuseTransmissionColor.r).toBeCloseTo(0x33 / 255);
        expect(matRef.current!.diffuseTransmissionColor.g).toBeCloseTo(0x66 / 255);
        expect(matRef.current!.diffuseTransmissionColor.b).toBeCloseTo(0x99 / 255);

        await t.unmount();
    });

    it('removing Sprite.clips cleans up clips without aliasing live comp._clips', async () => {
        const t = createTestRoot({ strictMode: true });
        const spriteRef = { current: null as SpriteComponent | null };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'spr' },
                el(HOST_COMPONENT, {
                    __system: 'sprite',
                    type: 'animated',
                    clips: {
                        k1: { name: 'idle', fps: 10, loop: true }
                    },
                    ref: spriteRef
                })
            )
        );

        expect(Object.keys(spriteRef.current!.clips)).toEqual(['idle']);

        // Remove clips prop -> restores empty clips map and detaches 'idle'
        await t.render(
            el(
                HOST_ENTITY,
                { name: 'spr' },
                el(HOST_COMPONENT, {
                    __system: 'sprite',
                    type: 'animated',
                    ref: spriteRef
                })
            )
        );

        expect(Object.keys(spriteRef.current!.clips)).toEqual([]);

        await t.unmount();
    });

    it('adopted GLB entity with authored enabled=false stays disabled across <Activity> hide/unhide', async () => {
        const t = createTestRoot({ strictMode: true });
        const authored = new Entity('glb-hidden', t.app);
        authored.enabled = false;
        t.app.root.addChild(authored);

        function Scene({ mode }: { mode: 'visible' | 'hidden' }) {
            return createElement(
                Activity,
                { mode },
                el(HOST_ENTITY, {
                    __owned: false,
                    __resolveEntity: () => authored
                })
            );
        }

        await t.render(createElement(Scene, { mode: 'visible' }));
        expect(authored.enabled).toBe(false);

        await t.render(createElement(Scene, { mode: 'hidden' }));
        expect(authored.enabled).toBe(false);

        await t.render(createElement(Scene, { mode: 'visible' }));
        expect(authored.enabled).toBe(false);

        await t.unmount();
    });

    it('__DEV__ suggests virtual Entity descriptor prop typos like postion -> position', async () => {
        resetWarningsForTests();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const t = createTestRoot();

        await t.render(el(HOST_ENTITY, { name: 'typo', postion: [1, 2, 3] }));

        expect(warnSpy.mock.calls.some((args) => String(args[0]).includes('Did you mean "position"?'))).toBe(true);

        warnSpy.mockRestore();
        await t.unmount();
    });
});
