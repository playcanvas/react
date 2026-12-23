import { Color, Entity, Script as PcScript, Vec2, Vec3, Vec4 } from 'playcanvas';
import type { ElementComponent, LightComponent } from 'playcanvas';
import { Activity, createElement } from 'react';
import { describe, expect, it } from 'vitest';

import { Collision, Entity as SceneEntity, Light, Script, createPortal } from '../index.ts';
import { parseColorInto } from '../props/color.ts';
import { propValuesEqual } from '../props/equality.ts';
import { HOST_COMPONENT, HOST_ENTITY } from '../reconciler/host-types.ts';
import { createTestRoot } from '../testing.ts';

function el(type: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    return createElement(type as never, props, ...(children as never[]));
}

describe('Props Engine (pure Node)', () => {
    it('restores enabled when an override added while hidden is removed after reveal', async () => {
        class Probe extends PcScript {
            static scriptName = 'probe';
        }
        const t = createTestRoot({ strictMode: true });
        const draw = (mode: 'visible' | 'hidden', enabled?: boolean) =>
            t.render(
                <SceneEntity name="parent">
                    <Activity mode={mode}>
                        <SceneEntity name="child" enabled={enabled} />
                        <Light enabled={enabled} />
                        <Collision enabled={enabled} />
                        <Script script={Probe} enabled={enabled} />
                    </Activity>
                </SceneEntity>
            );
        try {
            await draw('visible');
            const parent = t.app.root.findByName('parent') as Entity;
            const targets = [parent.children[0], parent.light!, parent.collision!, parent.script!.get(Probe)!];
            await draw('hidden');
            await draw('hidden', false);
            await draw('visible', false);
            for (const target of targets) expect(target.enabled).toBe(false);
            await draw('visible');
            for (const target of targets) expect(target.enabled).toBe(true);
        } finally {
            await t.unmount();
        }
    });

    it('restores owned and authored enabled defaults after hidden edits', async () => {
        const t = createTestRoot({ strictMode: true });
        const target = new Entity('authored', t.app);
        t.app.root.addChild(target);
        const light = target.addComponent('light', { enabled: false })!;
        const scene = (mode: 'hidden' | 'visible', override: boolean) => (
            <>
                <Activity mode={mode}>
                    {el(HOST_ENTITY, { name: 'owned', enabled: override ? false : undefined })}
                </Activity>
                {createPortal(
                    <Activity mode={mode}>
                        <Light enabled={override ? true : undefined} />
                    </Activity>,
                    target
                )}
            </>
        );
        try {
            await t.render(scene('visible', true));
            const owned = t.app.root.findByName('owned') as Entity;
            expect(owned.enabled).toBe(false);
            expect(light.enabled).toBe(true);
            await t.rerender(scene('visible', false));
            expect(owned.enabled).toBe(true);
            expect(light.enabled).toBe(false);

            await t.rerender(scene('hidden', false));
            await t.rerender(scene('hidden', true));
            expect(light.enabled).toBe(false);
            await t.rerender(scene('hidden', false));
            expect(owned.enabled).toBe(false);
            await t.rerender(scene('visible', false));
            expect(owned.enabled).toBe(true);
            expect(light.enabled).toBe(false);
        } finally {
            await t.unmount();
        }
    });

    it('inline tuples never clobber script-mutated transforms on parent re-render', async () => {
        const t = createTestRoot({ strictMode: true });

        function Scene({ tick, pos }: { tick: number; pos: [number, number, number] }) {
            void tick;
            return el(HOST_ENTITY, { name: 'mover', position: pos, scale: 2 });
        }

        await t.render(createElement(Scene, { tick: 0, pos: [0, 1, 0] }));
        const mover = t.app.root.findByName('mover') as Entity;
        expect(mover.getLocalPosition().y).toBe(1);
        expect(mover.getLocalScale().x).toBe(2);

        // Simulate a script or physics system animating the entity's transform
        mover.setLocalPosition(10, 20, 30);

        // Parent re-renders with a fresh inline tuple `[0, 1, 0]` that equals prevProps
        await t.render(createElement(Scene, { tick: 1, pos: [0, 1, 0] }));
        expect(mover.getLocalPosition().x).toBe(10);
        expect(mover.getLocalPosition().y).toBe(20);
        expect(mover.getLocalPosition().z).toBe(30);

        // Changing the prop genuinely updates the same Entity's transform
        await t.render(createElement(Scene, { tick: 2, pos: [5, 6, 7] }));
        expect(t.app.root.findByName('mover')).toBe(mover);
        expect(mover.getLocalPosition().x).toBe(5);
        expect(mover.getLocalPosition().y).toBe(6);
        expect(mover.getLocalPosition().z).toBe(7);

        await t.unmount();
    });

    it('Light.color and Light.cookieOffset never alias across sibling lights or skip updates', async () => {
        const t = createTestRoot({ strictMode: true });
        const lightA = { current: null as LightComponent | null };
        const lightB = { current: null as LightComponent | null };

        function Lights({ colorA, colorB, offsetA }: { colorA: string; colorB: string; offsetA: [number, number] }) {
            return el(
                HOST_ENTITY,
                { name: 'rig' },
                el(
                    HOST_ENTITY,
                    { name: 'lightA' },
                    el(HOST_COMPONENT, {
                        __system: 'light',
                        type: 'spot',
                        color: colorA,
                        cookieOffset: offsetA,
                        ref: lightA
                    })
                ),
                el(
                    HOST_ENTITY,
                    { name: 'lightB' },
                    el(HOST_COMPONENT, {
                        __system: 'light',
                        type: 'spot',
                        color: colorB,
                        cookieOffset: [0.25, 0.75],
                        ref: lightB
                    })
                )
            );
        }

        await t.render(createElement(Lights, { colorA: '#ff0000', colorB: '#0000ff', offsetA: [0.1, 0.2] }));

        // No aliasing between sibling lights!
        expect(lightA.current!.color).not.toBe(lightB.current!.color);
        expect(lightA.current!.color.r).toBeCloseTo(1);
        expect(lightA.current!.color.b).toBeCloseTo(0);
        expect(lightB.current!.color.r).toBeCloseTo(0);
        expect(lightB.current!.color.b).toBeCloseTo(1);

        expect(lightA.current!.cookieOffset).not.toBe(lightB.current!.cookieOffset);
        expect(lightA.current!.cookieOffset.x).toBeCloseTo(0.1);
        expect(lightA.current!.cookieOffset.y).toBeCloseTo(0.2);

        // Repeated updates to cookieOffset must NOT be skipped by PlayCanvas's `oldValue === newValue` guard
        await t.render(createElement(Lights, { colorA: '#00ff00', colorB: '#0000ff', offsetA: [0.4, 0.5] }));
        expect(lightA.current!.color.g).toBeCloseTo(1);
        expect(lightA.current!.cookieOffset.x).toBeCloseTo(0.4);
        expect(lightA.current!.cookieOffset.y).toBeCloseTo(0.5);

        await t.render(createElement(Lights, { colorA: '#00ff00', colorB: '#0000ff', offsetA: [0.8, 0.9] }));
        expect(lightA.current!.cookieOffset.x).toBeCloseTo(0.8);
        expect(lightA.current!.cookieOffset.y).toBeCloseTo(0.9);
        // Sibling lightB stayed completely untouched
        expect(lightB.current!.cookieOffset.x).toBeCloseTo(0.25);
        expect(lightB.current!.cookieOffset.y).toBeCloseTo(0.75);

        await t.unmount();
    });

    it('restores lazily snapshotted defaults on prop removal, including across Element.type transitions and Light.cookieScale with cookieAngle', async () => {
        const t = createTestRoot({ strictMode: true });
        const elemRef = { current: null as ElementComponent | null };
        const lightRef = { current: null as LightComponent | null };

        function Scene({
            elementType,
            text,
            color,
            lightColor,
            cookieScale,
            cookieAngle
        }: {
            elementType: 'text' | 'image';
            text?: string;
            color?: string;
            lightColor?: string;
            cookieScale?: [number, number];
            cookieAngle?: number;
        }) {
            return el(
                HOST_ENTITY,
                { name: 'root' },
                el(
                    HOST_ENTITY,
                    { name: 'ui' },
                    el(HOST_COMPONENT, {
                        __system: 'element',
                        type: elementType,
                        text,
                        color,
                        ref: elemRef
                    })
                ),
                el(
                    HOST_ENTITY,
                    { name: 'lamp' },
                    el(HOST_COMPONENT, {
                        __system: 'light',
                        type: 'spot',
                        color: lightColor,
                        cookieScale,
                        cookieAngle,
                        ref: lightRef
                    })
                )
            );
        }

        await t.render(
            createElement(Scene, {
                elementType: 'text',
                text: 'hello',
                color: '#ff0000',
                lightColor: '#00ff00',
                cookieScale: [2, 3],
                cookieAngle: 45
            })
        );

        expect(elemRef.current!.type).toBe('text');
        expect(elemRef.current!.text).toBe('hello');
        expect(elemRef.current!.color.r).toBeCloseTo(1);
        expect(elemRef.current!.color.g).toBeCloseTo(0);

        // Switch Element.type text -> image while keeping color prop: image should receive color="#ff0000"
        await t.render(
            createElement(Scene, {
                elementType: 'image',
                color: '#ff0000',
                lightColor: undefined,
                cookieScale: undefined,
                cookieAngle: 45
            })
        );

        expect(elemRef.current!.type).toBe('image');
        expect(elemRef.current!.color.r).toBeCloseTo(1);
        expect(elemRef.current!.color.g).toBeCloseTo(0);

        // Light.color restored to white default; removing cookieScale while cookieAngle !== 0 did NOT crash
        expect(lightRef.current!.color.r).toBeCloseTo(1);
        expect(lightRef.current!.color.g).toBeCloseTo(1);
        expect(lightRef.current!.color.b).toBeCloseTo(1);

        // Remove color from image element -> restores image's default white color
        await t.render(
            createElement(Scene, {
                elementType: 'image',
                color: undefined,
                lightColor: undefined,
                cookieScale: undefined,
                cookieAngle: undefined
            })
        );
        expect(elemRef.current!.color.r).toBeCloseTo(1);
        expect(elemRef.current!.color.g).toBeCloseTo(1);
        expect(elemRef.current!.color.b).toBeCloseTo(1);

        await t.unmount();
    });

    it('parseColorInto and propValuesEqual cover all formats and edge cases accurately', () => {
        const out = new Color();

        expect(parseColorInto('#f0a', out)).toBe(true);
        expect(out.r).toBeCloseTo(1);
        expect(out.g).toBeCloseTo(0);
        expect(out.b).toBeCloseTo(170 / 255);
        expect(out.a).toBeCloseTo(1);

        expect(parseColorInto('#11223380', out)).toBe(true);
        expect(out.r).toBeCloseTo(0x11 / 255);
        expect(out.g).toBeCloseTo(0x22 / 255);
        expect(out.b).toBeCloseTo(0x33 / 255);
        expect(out.a).toBeCloseTo(0x80 / 255);

        expect(parseColorInto(0xff8000, out)).toBe(true);
        expect(out.r).toBeCloseTo(1);
        expect(out.g).toBeCloseTo(0x80 / 255);
        expect(out.b).toBeCloseTo(0);

        expect(parseColorInto('ReBeCcApUrPlE', out)).toBe(true);
        expect(out.r).toBeCloseTo(0x66 / 255);
        expect(out.g).toBeCloseTo(0x33 / 255);
        expect(out.b).toBeCloseTo(0x99 / 255);

        expect(parseColorInto('transparent', out)).toBe(true);
        expect(out.a).toBe(0);

        expect(parseColorInto([2.0, 0.5, 0.25], out)).toBe(true);
        expect(out.r).toBe(2.0);
        expect(out.a).toBe(1);

        expect(propValuesEqual(NaN, NaN)).toBe(true);
        expect(propValuesEqual(+0, -0)).toBe(true);
        expect(propValuesEqual([1, 2, 3], [1, 2, 3])).toBe(true);
        expect(propValuesEqual([1, 2, 3], [1, 2, 4])).toBe(false);
        expect(propValuesEqual(new Vec3(1, 2, 3), new Vec3(1, 2, 3))).toBe(true);
        expect(propValuesEqual(new Vec3(1, 2, 3), new Vec4(1, 2, 3, 99))).toBe(false);
        expect(propValuesEqual(new Vec2(1, 2), new Vec2(1, 2))).toBe(true);
        expect(propValuesEqual(new Float32Array([1, 2]), new Float32Array([1, 2]))).toBe(true);
        expect(propValuesEqual(new Float32Array([1, 2]), new Int32Array([1, 2]))).toBe(false);
    });
});
