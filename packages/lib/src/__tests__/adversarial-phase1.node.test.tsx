import { Color, Entity, Quat, Script, StandardMaterial, Vec3 } from 'playcanvas';
import type {
    ButtonComponent,
    CameraComponent,
    CollisionComponent,
    ElementComponent,
    GSplatComponent,
    LightComponent,
    RenderComponent,
    ScreenComponent
} from 'playcanvas';
import { Activity, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    FrameScheduler,
    HOST_COMPONENT,
    HOST_ENTITY,
    HOST_RESOURCE,
    HOST_SCRIPT,
    createPortal,
    getFrameLoopManager,
    splatPreset,
    useAppEvent
} from '../core.ts';
import { resetWarningsForTests } from '../props/env.ts';
import { createTestRoot } from '../testing.ts';

function el(type: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    return createElement(type as never, props, ...(children as never[]));
}

interface MockRafHarness {
    readonly pendingCount: number;
    readonly scheduledIds: number[];
    readonly cancelledIds: number[];
    flushNext: (timestamp: number) => boolean;
    flushAll: (timestamp: number) => number;
    restore: () => void;
}

function installMockRaf(): MockRafHarness {
    const prevRaf = globalThis.requestAnimationFrame;
    const prevCancel = globalThis.cancelAnimationFrame;

    let nextId = 1;
    const queue = new Map<number, FrameRequestCallback>();
    const scheduledIds: number[] = [];
    const cancelledIds: number[] = [];

    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback): number => {
        const id = nextId++;
        queue.set(id, cb);
        scheduledIds.push(id);
        return id;
    }) as typeof requestAnimationFrame;

    globalThis.cancelAnimationFrame = ((id: number): void => {
        if (queue.delete(id)) {
            cancelledIds.push(id);
        }
    }) as typeof cancelAnimationFrame;

    return {
        get pendingCount() {
            return queue.size;
        },
        scheduledIds,
        cancelledIds,
        flushNext(timestamp: number): boolean {
            const first = queue.entries().next();
            if (first.done) {
                return false;
            }
            const [id, cb] = first.value;
            queue.delete(id);
            cb(timestamp);
            return true;
        },
        flushAll(timestamp: number): number {
            const batch = Array.from(queue.entries());
            queue.clear();
            for (const [, cb] of batch) {
                cb(timestamp);
            }
            return batch.length;
        },
        restore(): void {
            globalThis.requestAnimationFrame = prevRaf;
            globalThis.cancelAnimationFrame = prevCancel;
        }
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    resetWarningsForTests();
});

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Adversarial Phase 1 Gate ($label)', ({ strictMode }) => {
    it('1. dynamically mounts entity, component (enabled=false), script, and resource into already-mounted parent and restores enabled to true on removal', async () => {
        const t = createTestRoot({ strictMode });
        let scriptInitCalls = 0;

        class DynamicScript extends Script {
            static scriptName = 'dynamicScript';
            speed = 1;
            initialize() {
                scriptInitCalls++;
            }
        }

        const parentRef = { current: null as Entity | null };
        const childEntityRef = { current: null as Entity | null };
        const lightRef = { current: null as LightComponent | null };
        const collisionRef = { current: null as CollisionComponent | null };
        const cameraRef = { current: null as CameraComponent | null };
        const scriptRef = { current: null as DynamicScript | null };
        const renderRef = { current: null as RenderComponent | null };
        const matRef = { current: null as StandardMaterial | null };

        let matUpdateCalls = 0;
        let matDisposeCalls = 0;

        // Initial commit: already-mounted & enabled parent with a render component
        await t.render(
            el(
                HOST_ENTITY,
                { name: 'parent', ref: parentRef },
                el(HOST_COMPONENT, { __system: 'render', type: 'box', ref: renderRef })
            )
        );

        expect(parentRef.current?.enabled).toBe(true);
        expect(renderRef.current?.enabled).toBe(true);

        // Dynamic mount of all 4 archetypes into already-mounted parents
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'parent', ref: parentRef },
                el(
                    HOST_COMPONENT,
                    { __system: 'render', type: 'box', ref: renderRef },
                    el(HOST_RESOURCE, {
                        __descriptorKey: 'standardmaterial',
                        __construct: () => new StandardMaterial(),
                        __afterUpdate: (m: StandardMaterial) => {
                            matUpdateCalls++;
                            m.update();
                        },
                        __dispose: (m: StandardMaterial) => {
                            matDisposeCalls++;
                            m.destroy();
                        },
                        __attach: 'material',
                        diffuse: '#ff0000',
                        ref: matRef
                    })
                ),
                el(HOST_ENTITY, { name: 'dynChild', enabled: false, ref: childEntityRef }),
                el(HOST_COMPONENT, { __system: 'light', enabled: false, intensity: 2, ref: lightRef }),
                el(HOST_COMPONENT, { __system: 'collision', type: 'box', enabled: false, ref: collisionRef }),
                el(HOST_COMPONENT, { __system: 'camera', ref: cameraRef }),
                el(HOST_SCRIPT, { __script: DynamicScript, enabled: false, speed: 7, ref: scriptRef })
            )
        );

        expect(childEntityRef.current?.enabled).toBe(false);
        expect(lightRef.current?.enabled).toBe(false);
        expect(lightRef.current?.intensity).toBe(2);
        expect(collisionRef.current?.enabled).toBe(false);
        expect(cameraRef.current?.enabled).toBe(true);
        expect(scriptRef.current?.enabled).toBe(false);
        expect(scriptRef.current?.speed).toBe(7);
        expect(scriptInitCalls).toBe(0);
        expect(matRef.current).toBeInstanceOf(StandardMaterial);
        expect(renderRef.current?.material).toBe(matRef.current);
        expect(matUpdateCalls).toBeGreaterThanOrEqual(1);

        // Remove `enabled={false}` from dynamically mounted entity, components, and script
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'parent', ref: parentRef },
                el(HOST_COMPONENT, { __system: 'render', type: 'box', ref: renderRef }),
                el(HOST_ENTITY, { name: 'dynChild', ref: childEntityRef }),
                el(HOST_COMPONENT, { __system: 'light', intensity: 2, ref: lightRef }),
                el(HOST_COMPONENT, { __system: 'collision', type: 'box', ref: collisionRef }),
                el(HOST_COMPONENT, { __system: 'camera', ref: cameraRef }),
                el(HOST_SCRIPT, { __script: DynamicScript, speed: 7, ref: scriptRef })
            )
        );

        expect(childEntityRef.current?.enabled).toBe(true);
        expect(lightRef.current?.enabled).toBe(true);
        expect(collisionRef.current?.enabled).toBe(true);
        expect(scriptRef.current?.enabled).toBe(true);
        expect(scriptInitCalls).toBe(1);
        // Resource was removed: detached & disposed
        expect(matDisposeCalls).toBe(1);
        expect(renderRef.current?.material).not.toBe(matRef.current);

        await t.unmount();
    });

    it('2. reorders script siblings accurately and manages entity.script ownership on owned vs adopted entities', async () => {
        const t = createTestRoot({ strictMode });

        class ScriptA extends Script {
            static scriptName = 'scriptA';
        }
        class ScriptB extends Script {
            static scriptName = 'scriptB';
        }
        class ScriptC extends Script {
            static scriptName = 'scriptC';
        }
        class PreExistingScript extends Script {
            static scriptName = 'preExistingScript';
        }

        const scriptMap = { A: ScriptA, B: ScriptB, C: ScriptC };
        type ScriptId = keyof typeof scriptMap;

        const entityRef = { current: null as Entity | null };

        const renderOrder = (order: ScriptId[]) =>
            t.rerender(
                el(
                    HOST_ENTITY,
                    { name: 'scriptHost', ref: entityRef },
                    ...order.map((id) => el(HOST_SCRIPT, { key: id, __script: scriptMap[id] }))
                )
            );

        const getScriptNames = (entity: Entity | null): string[] => {
            if (!entity?.script) {
                return [];
            }
            return entity.script.scripts.map(
                (s) => (s.constructor as { scriptName?: string }).scriptName ?? s.constructor.name
            );
        };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'scriptHost', ref: entityRef },
                el(HOST_SCRIPT, { key: 'A', __script: ScriptA }),
                el(HOST_SCRIPT, { key: 'B', __script: ScriptB }),
                el(HOST_SCRIPT, { key: 'C', __script: ScriptC })
            )
        );

        expect(getScriptNames(entityRef.current)).toEqual(['scriptA', 'scriptB', 'scriptC']);

        // Reorder to [C, A, B] (moves C before A via insertBefore)
        await renderOrder(['C', 'A', 'B']);
        expect(getScriptNames(entityRef.current)).toEqual(['scriptC', 'scriptA', 'scriptB']);

        // Reorder to [B, C, A] (exercises insertBefore + appendChild moves)
        await renderOrder(['B', 'C', 'A']);
        expect(getScriptNames(entityRef.current)).toEqual(['scriptB', 'scriptC', 'scriptA']);

        // Reorder to [C, A, B] again (moves B to end via appendChild)
        await renderOrder(['C', 'A', 'B']);
        expect(getScriptNames(entityRef.current)).toEqual(['scriptC', 'scriptA', 'scriptB']);

        // Reorder alongside a non-script component sibling so non-script children don't skew script indices
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'scriptHost', ref: entityRef },
                el(HOST_COMPONENT, { __system: 'light' }),
                el(HOST_SCRIPT, { key: 'A', __script: ScriptA }),
                el(HOST_SCRIPT, { key: 'C', __script: ScriptC }),
                el(HOST_SCRIPT, { key: 'B', __script: ScriptB })
            )
        );
        expect(getScriptNames(entityRef.current)).toEqual(['scriptA', 'scriptC', 'scriptB']);

        // Remove one script -> entity.script remains with 2 scripts
        await renderOrder(['C', 'B']);
        expect(entityRef.current?.script).toBeDefined();
        expect(getScriptNames(entityRef.current)).toEqual(['scriptC', 'scriptB']);

        // Remove last scripts -> React owned entity.script so it MUST be removed
        await renderOrder([]);
        expect(entityRef.current?.script).toBeUndefined();

        // Adopted entity with pre-existing entity.script: removing all React scripts must leave entity.script intact
        const adoptedEntity = new Entity('adoptedScriptHost', t.app);
        t.app.root.addChild(adoptedEntity);
        adoptedEntity.addComponent('script');
        adoptedEntity.script!.create(PreExistingScript, { preloading: false });

        await t.rerender(
            el(
                HOST_ENTITY,
                { key: 'adopted', __owned: false, __resolveEntity: () => adoptedEntity },
                el(HOST_SCRIPT, { key: 'A', __script: ScriptA }),
                el(HOST_SCRIPT, { key: 'B', __script: ScriptB })
            )
        );

        expect(adoptedEntity.script).toBeDefined();
        expect(getScriptNames(adoptedEntity)).toContain('preExistingScript');
        expect(getScriptNames(adoptedEntity)).toContain('scriptA');
        expect(getScriptNames(adoptedEntity)).toContain('scriptB');

        // Unmount React scripts from adopted entity
        await t.rerender(el(HOST_ENTITY, { key: 'adopted', __owned: false, __resolveEntity: () => adoptedEntity }));

        expect(adoptedEntity.script).toBeDefined();
        expect(getScriptNames(adoptedEntity)).toEqual(['preExistingScript']);

        await t.unmount();
    });

    it('3. throws helpful __DEV__ error naming the required preset when a ComponentSystem is missing', async () => {
        const t = createTestRoot({ strictMode, presets: splatPreset });
        try {
            let lightError: unknown = null;
            try {
                await t.render(el(HOST_ENTITY, { name: 'missingLight' }, el(HOST_COMPONENT, { __system: 'light' })));
            } catch (err) {
                lightError = err;
            }
            expect(lightError).toBeInstanceOf(Error);
            expect((lightError as Error).message).toContain('light');
            expect((lightError as Error).message).toContain('standard3dPreset');
        } finally {
            await t.unmount();
        }

        const t2 = createTestRoot({ strictMode, presets: splatPreset });
        try {
            let soundError: unknown = null;
            try {
                await t2.render(el(HOST_ENTITY, { name: 'missingSound' }, el(HOST_COMPONENT, { __system: 'sound' })));
            } catch (err) {
                soundError = err;
            }
            expect(soundError).toBeInstanceOf(Error);
            expect((soundError as Error).message).toContain('sound');
            expect((soundError as Error).message).toContain('audioPreset');
        } finally {
            await t2.unmount();
        }
    });

    it('4. prevents math aliasing on sibling Button.*Tint (refPingPong) and Collision.halfExtents (refInPlace) and defeats === guard', async () => {
        const t = createTestRoot({ strictMode });
        const btn1Ref = { current: null as ButtonComponent | null };
        const btn2Ref = { current: null as ButtonComponent | null };
        const col1Ref = { current: null as CollisionComponent | null };
        const col2Ref = { current: null as CollisionComponent | null };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'root' },
                el(
                    HOST_ENTITY,
                    { name: 'btn1' },
                    el(HOST_COMPONENT, { __system: 'element', type: 'image' }),
                    el(HOST_COMPONENT, {
                        __system: 'button',
                        hoverTint: '#ff0000',
                        pressedTint: '#00ff00',
                        inactiveTint: '#0000ff',
                        hitPadding: [1, 2, 3, 4],
                        ref: btn1Ref
                    })
                ),
                el(
                    HOST_ENTITY,
                    { name: 'btn2' },
                    el(HOST_COMPONENT, { __system: 'element', type: 'image' }),
                    el(HOST_COMPONENT, {
                        __system: 'button',
                        hoverTint: '#00ffff',
                        pressedTint: '#ff00ff',
                        inactiveTint: '#ffff00',
                        hitPadding: [5, 6, 7, 8],
                        ref: btn2Ref
                    })
                ),
                el(
                    HOST_ENTITY,
                    { name: 'col1' },
                    el(HOST_COMPONENT, {
                        __system: 'collision',
                        type: 'box',
                        halfExtents: [1, 2, 3],
                        linearOffset: [0.5, 1.5, 2.5],
                        ref: col1Ref
                    })
                ),
                el(
                    HOST_ENTITY,
                    { name: 'col2' },
                    el(HOST_COMPONENT, {
                        __system: 'collision',
                        type: 'box',
                        halfExtents: [4, 5, 6],
                        linearOffset: [3.5, 4.5, 5.5],
                        ref: col2Ref
                    })
                )
            )
        );

        const btn1 = btn1Ref.current!;
        const btn2 = btn2Ref.current!;
        const col1 = col1Ref.current!;
        const col2 = col2Ref.current!;

        // Sibling buttons must NOT alias tint / hitPadding objects
        expect(btn1.hoverTint).not.toBe(btn2.hoverTint);
        expect(btn1.pressedTint).not.toBe(btn2.pressedTint);
        expect(btn1.inactiveTint).not.toBe(btn2.inactiveTint);
        expect(btn1.hitPadding).not.toBe(btn2.hitPadding);

        expect(btn1.hoverTint.r).toBeCloseTo(1);
        expect(btn1.hoverTint.g).toBeCloseTo(0);
        expect(btn2.hoverTint.r).toBeCloseTo(0);
        expect(btn2.hoverTint.g).toBeCloseTo(1);
        expect(btn2.hoverTint.b).toBeCloseTo(1);

        // Sibling colliders must NOT alias halfExtents / linearOffset
        expect(col1.halfExtents).not.toBe(col2.halfExtents);
        expect(col1.linearOffset).not.toBe(col2.linearOffset);
        expect([col1.halfExtents.x, col1.halfExtents.y, col1.halfExtents.z]).toEqual([1, 2, 3]);
        expect([col2.halfExtents.x, col2.halfExtents.y, col2.halfExtents.z]).toEqual([4, 5, 6]);

        // Repeated updates to btn1.hoverTint must alternate object identity (defeating PlayCanvas's === guard)
        const ref0 = btn1.hoverTint;
        const hoverColors: [string, [number, number, number]][] = [
            ['#00ff00', [0, 1, 0]],
            ['#0000ff', [0, 0, 1]],
            ['#ffff00', [1, 1, 0]],
            ['#ff00ff', [1, 0, 1]]
        ];

        let prevHoverRef = ref0;
        for (const [hex, [r, g, b]] of hoverColors) {
            await t.rerender(
                el(
                    HOST_ENTITY,
                    { name: 'root' },
                    el(
                        HOST_ENTITY,
                        { name: 'btn1' },
                        el(HOST_COMPONENT, { __system: 'element', type: 'image' }),
                        el(HOST_COMPONENT, {
                            __system: 'button',
                            hoverTint: hex,
                            pressedTint: '#00ff00',
                            inactiveTint: '#0000ff',
                            hitPadding: [1, 2, 3, 4],
                            ref: btn1Ref
                        })
                    ),
                    el(
                        HOST_ENTITY,
                        { name: 'btn2' },
                        el(HOST_COMPONENT, { __system: 'element', type: 'image' }),
                        el(HOST_COMPONENT, {
                            __system: 'button',
                            hoverTint: '#00ffff',
                            pressedTint: '#ff00ff',
                            inactiveTint: '#ffff00',
                            hitPadding: [5, 6, 7, 8],
                            ref: btn2Ref
                        })
                    ),
                    el(
                        HOST_ENTITY,
                        { name: 'col1' },
                        el(HOST_COMPONENT, {
                            __system: 'collision',
                            type: 'box',
                            halfExtents: [7, 8, 9],
                            linearOffset: [0.5, 1.5, 2.5],
                            ref: col1Ref
                        })
                    ),
                    el(
                        HOST_ENTITY,
                        { name: 'col2' },
                        el(HOST_COMPONENT, {
                            __system: 'collision',
                            type: 'box',
                            halfExtents: [4, 5, 6],
                            linearOffset: [3.5, 4.5, 5.5],
                            ref: col2Ref
                        })
                    )
                )
            );

            expect(btn1.hoverTint).not.toBe(prevHoverRef);
            expect(btn1.hoverTint.r).toBeCloseTo(r);
            expect(btn1.hoverTint.g).toBeCloseTo(g);
            expect(btn1.hoverTint.b).toBeCloseTo(b);
            // Sibling button completely untouched
            expect(btn2.hoverTint.r).toBeCloseTo(0);
            expect(btn2.hoverTint.g).toBeCloseTo(1);
            expect(btn2.hoverTint.b).toBeCloseTo(1);
            prevHoverRef = btn1.hoverTint;
        }

        // Collider 1 updated without touching Collider 2
        expect([col1.halfExtents.x, col1.halfExtents.y, col1.halfExtents.z]).toEqual([7, 8, 9]);
        expect([col2.halfExtents.x, col2.halfExtents.y, col2.halfExtents.z]).toEqual([4, 5, 6]);
        expect(col1.halfExtents).not.toBe(col2.halfExtents);

        await t.unmount();
    });

    it('5. diffs Entity tags cleanly and swaps rotation -> quaternion in the same commit without clobbering', async () => {
        const t = createTestRoot({ strictMode });
        const entityRef = { current: null as Entity | null };

        await t.render(
            el(HOST_ENTITY, {
                name: 'rotator',
                tags: ['enemy', 'boss'],
                rotation: [0, 90, 0],
                ref: entityRef
            })
        );

        const entity = entityRef.current!;
        expect(entity.tags.list().sort()).toEqual(['boss', 'enemy']);
        expect(entity.getLocalEulerAngles().y).toBeCloseTo(90, 2);

        // Same commit: diff tags AND remove `rotation` while adding non-identity `quaternion` (90 deg around X)
        const qx90 = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
        await t.rerender(
            el(HOST_ENTITY, {
                name: 'rotator',
                tags: ['boss', 'flying'],
                quaternion: qx90,
                ref: entityRef
            })
        );

        expect(entity.tags.list().sort()).toEqual(['boss', 'flying']);
        expect(entity.tags.has('enemy')).toBe(false);
        const q1 = entity.getLocalRotation();
        expect(q1.x).toBeCloseTo(Math.SQRT1_2, 4);
        expect(q1.y).toBeCloseTo(0, 4);
        expect(q1.z).toBeCloseTo(0, 4);
        expect(q1.w).toBeCloseTo(Math.SQRT1_2, 4);

        // Swap tags to string shorthand, and swap quaternion -> rotation in same commit
        await t.rerender(
            el(HOST_ENTITY, {
                name: 'rotator',
                tags: 'solo',
                rotation: [0, 0, 45],
                ref: entityRef
            })
        );

        expect(entity.tags.list()).toEqual(['solo']);
        expect(entity.getLocalEulerAngles().x).toBeCloseTo(0, 2);
        expect(entity.getLocalEulerAngles().y).toBeCloseTo(0, 2);
        expect(entity.getLocalEulerAngles().z).toBeCloseTo(45, 2);

        // Swap rotation -> identity quaternion [0, 0, 0, 1] in same commit and remove tags
        await t.rerender(
            el(HOST_ENTITY, {
                name: 'rotator',
                quaternion: [0, 0, 0, 1],
                ref: entityRef
            })
        );

        expect(entity.tags.list()).toEqual([]);
        const q2 = entity.getLocalRotation();
        expect(q2.x).toBeCloseTo(0, 4);
        expect(q2.y).toBeCloseTo(0, 4);
        expect(q2.z).toBeCloseTo(0, 4);
        expect(q2.w).toBeCloseTo(1, 4);

        await t.unmount();
    });

    it('6. handles multi-step Element.type transitions (group -> text -> image -> text) with prop adds & removals', async () => {
        const t = createTestRoot({ strictMode });
        const elemRef = { current: null as ElementComponent | null };

        // Step 1: group
        await t.render(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'group',
                    width: 200,
                    height: 100,
                    ref: elemRef
                })
            )
        );

        const elem = elemRef.current!;
        expect(elem.type).toBe('group');
        expect(elem.width).toBe(200);
        expect(elem.height).toBe(100);

        // Step 2: group -> text (add text, fontSize, color)
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'text',
                    width: 200,
                    height: 100,
                    text: 'Hello',
                    fontSize: 42,
                    color: '#ff0000',
                    ref: elemRef
                })
            )
        );

        expect(elem.type).toBe('text');
        expect(elem.text).toBe('Hello');
        expect(elem.fontSize).toBe(42);
        expect(elem.color.r).toBeCloseTo(1);
        expect(elem.color.g).toBeCloseTo(0);
        expect(elem.color.b).toBeCloseTo(0);

        // Step 3: text -> image (drop text/fontSize, change color to green, add opacity)
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'image',
                    width: 200,
                    height: 100,
                    color: '#00ff00',
                    opacity: 0.5,
                    ref: elemRef
                })
            )
        );

        expect(elem.type).toBe('image');
        expect(elem.color.r).toBeCloseTo(0);
        expect(elem.color.g).toBeCloseTo(1);
        expect(elem.color.b).toBeCloseTo(0);
        expect(elem.opacity).toBeCloseTo(0.5);

        // Step 4: image -> text (keep color="#00ff00" UNCHANGED so subtype change must re-apply it!)
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'text',
                    width: 200,
                    height: 100,
                    text: 'Back',
                    color: '#00ff00',
                    ref: elemRef
                })
            )
        );

        expect(elem.type).toBe('text');
        expect(elem.text).toBe('Back');
        expect(elem.color.r).toBeCloseTo(0);
        expect(elem.color.g).toBeCloseTo(1);
        expect(elem.color.b).toBeCloseTo(0);
        // Fresh text sub-object default fontSize (32), NOT stale 42
        expect(elem.fontSize).toBe(32);
        expect(elem.opacity).toBeCloseTo(1);

        // Step 5: remove text & color while staying text -> restore text defaults
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'text',
                    width: 200,
                    height: 100,
                    ref: elemRef
                })
            )
        );

        expect(elem.text).toBe('');
        expect(elem.color.r).toBeCloseTo(1);
        expect(elem.color.g).toBeCloseTo(1);
        expect(elem.color.b).toBeCloseTo(1);

        // Step 6: remove `type` prop -> restores default 'group'
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'uiNode' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    width: 200,
                    height: 100,
                    ref: elemRef
                })
            )
        );

        expect(elem.type).toBe('group');

        await t.unmount();
    });

    it('7. preserves mixed nested child enabled states across <Activity mode="hidden"> and defers mutations while hidden', async () => {
        const t = createTestRoot({ strictMode });
        let childBScriptInits = 0;

        class ChildBScript extends Script {
            static scriptName = 'childBScript';
            initialize() {
                childBScriptInits++;
            }
        }

        const wrapperRef = { current: null as Entity | null };
        const childARef = { current: null as Entity | null };
        const childBRef = { current: null as Entity | null };
        const directARef = { current: null as Entity | null };
        const directBRef = { current: null as Entity | null };

        const renderTree = (mode: 'hidden' | 'visible', bEnabled: boolean) =>
            createElement(
                Activity,
                { mode },
                el(
                    HOST_ENTITY,
                    { name: 'wrapper', ref: wrapperRef },
                    el(HOST_ENTITY, { name: 'childA', enabled: true, ref: childARef }),
                    el(
                        HOST_ENTITY,
                        { name: 'childB', enabled: bEnabled, ref: childBRef },
                        el(HOST_SCRIPT, { __script: ChildBScript })
                    )
                ),
                el(HOST_ENTITY, { name: 'directA', enabled: true, ref: directARef }),
                el(HOST_ENTITY, { name: 'directB', enabled: bEnabled, ref: directBRef })
            );

        // Start visible: A=true, B=false (capture live Entity instances before Activity detaches refs on hide)
        await t.render(renderTree('visible', false));
        const wrapper = wrapperRef.current!;
        const childA = childARef.current!;
        const childB = childBRef.current!;
        const directA = directARef.current!;
        const directB = directBRef.current!;

        expect(wrapper.enabled).toBe(true);
        expect(childA.enabled).toBe(true);
        expect(childB.enabled).toBe(false);
        expect(directA.enabled).toBe(true);
        expect(directB.enabled).toBe(false);
        expect(childBScriptInits).toBe(0);

        // Hide via <Activity mode="hidden">
        await t.rerender(renderTree('hidden', false));
        expect(wrapper.enabled).toBe(false);
        expect(childA.enabled).toBe(false);
        expect(childB.enabled).toBe(false);
        expect(directA.enabled).toBe(false);
        expect(directB.enabled).toBe(false);

        // Unhide with B still false -> A restores to true, B stays false
        await t.rerender(renderTree('visible', false));
        expect(wrapper.enabled).toBe(true);
        expect(childA.enabled).toBe(true);
        expect(childB.enabled).toBe(false);
        expect(directA.enabled).toBe(true);
        expect(directB.enabled).toBe(false);
        expect(childBScriptInits).toBe(0);

        // Hide again, then mutate B to enabled=true WHILE hidden
        await t.rerender(renderTree('hidden', false));
        await t.rerender(renderTree('hidden', true));

        // While hidden, B MUST NOT become enabled and its script MUST NOT initialize yet!
        expect(wrapper.enabled).toBe(false);
        expect(childB.enabled).toBe(false);
        expect(directB.enabled).toBe(false);
        expect(childBScriptInits).toBe(0);

        // Unhide -> B's mutation takes effect now!
        await t.rerender(renderTree('visible', true));
        expect(wrapper.enabled).toBe(true);
        expect(childA.enabled).toBe(true);
        expect(childB.enabled).toBe(true);
        expect(directA.enabled).toBe(true);
        expect(directB.enabled).toBe(true);
        expect(childBScriptInits).toBe(1);

        await t.unmount();
    });

    it('8. FrameScheduler stress: demand self-invalidation, always visibility pause/dt reset, portal wake, and clean dispose', async () => {
        // 8a. demand mode: callback inside update calls invalidate(1) -> queues follow-up rAF, renders it, then settles
        const raf = installMockRaf();
        try {
            const t = createTestRoot({ strictMode, frameloop: 'demand' });
            const renderSpy = vi.spyOn(t.app, 'render');
            let updateCount = 0;

            t.app.on('update', () => {
                updateCount++;
                if (updateCount === 1) {
                    // Request one follow-up frame from inside update
                    t.store.getState().invalidate(1);
                }
            });

            t.app.start();
            // After start in demand mode with no mutations, nothing is scheduled
            expect(raf.pendingCount).toBe(0);

            // Trigger frame 1
            t.store.getState().invalidate(1);
            expect(raf.pendingCount).toBe(1);

            // Execute frame 1 -> update calls invalidate(1), so scheduler MUST queue frame 2
            raf.flushNext(16);
            expect(updateCount).toBe(1);
            expect(renderSpy).toHaveBeenCalledTimes(1);
            expect(raf.pendingCount).toBe(1);

            // Execute frame 2 -> update does NOT invalidate, so scheduler MUST settle to 0 pending rAFs
            raf.flushNext(32);
            expect(updateCount).toBe(2);
            expect(renderSpy).toHaveBeenCalledTimes(2);
            expect(raf.pendingCount).toBe(0);

            // 8c. createPortal mutation wakes demand mode, while no-op portal re-render keeps it asleep
            const portalTarget = new Entity('portalTarget', t.app);
            t.app.root.addChild(portalTarget);
            const portalChildRef = { current: null as Entity | null };

            await t.render(
                el(
                    HOST_ENTITY,
                    { name: 'sceneRoot' },
                    createPortal(
                        el(HOST_ENTITY, { name: 'portalChild', position: [1, 2, 3], ref: portalChildRef }),
                        portalTarget
                    )
                )
            );
            // Initial mount mutated the engine -> wakes demand scheduler
            expect(raf.pendingCount).toBe(1);
            raf.flushAll(48);
            expect(raf.pendingCount).toBe(0);

            // No-op re-render with equivalent inline tuple inside portal -> MUST NOT wake demand mode
            await t.rerender(
                el(
                    HOST_ENTITY,
                    { name: 'sceneRoot' },
                    createPortal(
                        el(HOST_ENTITY, { name: 'portalChild', position: [1, 2, 3], ref: portalChildRef }),
                        portalTarget
                    )
                )
            );
            expect(raf.pendingCount).toBe(0);

            // Real mutation inside portal -> MUST wake demand mode
            await t.rerender(
                el(
                    HOST_ENTITY,
                    { name: 'sceneRoot' },
                    createPortal(
                        el(HOST_ENTITY, { name: 'portalChild', position: [9, 8, 7], ref: portalChildRef }),
                        portalTarget
                    )
                )
            );
            expect(raf.pendingCount).toBe(1);
            expect(portalChildRef.current?.getLocalPosition().x).toBeCloseTo(9);

            await t.unmount();
        } finally {
            raf.restore();
        }

        // 8b. always mode: setVisible(false) pauses ticking; setVisible(true) resumes and resets _time so dt doesn't spike
        const rafAlways = installMockRaf();
        let fakeNow = 1000;
        vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);
        try {
            const t = createTestRoot({ strictMode, frameloop: 'always' });
            const dts: number[] = [];
            t.app.on('update', (dt: number) => {
                dts.push(dt);
            });

            t.app.start();
            expect(rafAlways.pendingCount).toBe(1);

            fakeNow = 1016;
            rafAlways.flushNext(fakeNow);
            expect(dts.length).toBe(1);
            expect(rafAlways.pendingCount).toBe(1);

            // Hide tab -> cancels pending rAF and pauses ticking
            const scheduler = t.container.scheduler as FrameScheduler;
            scheduler.setVisible(false);
            expect(rafAlways.pendingCount).toBe(0);

            // Simulate 10 seconds passing while hidden
            fakeNow = 11016;
            expect(rafAlways.flushAll(fakeNow)).toBe(0);
            expect(dts.length).toBe(1);

            // Become visible again -> resets _time to fakeNow (11016) and schedules rAF
            scheduler.setVisible(true);
            expect(rafAlways.pendingCount).toBe(1);

            // Next rAF fires 16ms later (11032) -> dt must be ~0.016s, NOT a huge spike!
            fakeNow = 11032;
            rafAlways.flushNext(fakeNow);
            expect(dts.length).toBe(2);
            expect(dts[1]).toBeCloseTo(0.016, 3);

            await t.unmount();
        } finally {
            rafAlways.restore();
        }

        // 8d. dispose() restores app.tick and app.requestAnimationFrame cleanly
        const rafDispose = installMockRaf();
        try {
            const t = createTestRoot({ strictMode, frameloop: 'manual' });
            // Dispose the root's built-in scheduler first to inspect a fresh FrameScheduler cleanly
            t.container.scheduler.dispose();

            const origTick = t.app.tick;
            const origRaf = t.app.requestAnimationFrame;
            const hadOwnRaf = Object.prototype.hasOwnProperty.call(t.app, 'requestAnimationFrame');

            const standalone = new FrameScheduler(t.app, { mode: 'demand', attachInputListeners: false });
            expect(t.app.tick).not.toBe(origTick);
            expect(t.app.requestAnimationFrame).not.toBe(origRaf);

            standalone.dispose();
            expect(t.app.tick).toBe(origTick);
            expect(t.app.requestAnimationFrame).toBe(origRaf);
            expect(Object.prototype.hasOwnProperty.call(t.app, 'requestAnimationFrame')).toBe(hadOwnRaf);

            await t.unmount();
        } finally {
            rafDispose.restore();
        }
    });

    it('attaches demand listeners once per mode change and releases all of them on disposal', async () => {
        const t = createTestRoot({ strictMode, frameloop: 'manual' });
        t.container.scheduler.dispose();
        const scheduler = new FrameScheduler(t.app, { mode: 'manual' });
        const invalidate = vi.spyOn(scheduler, 'invalidate');
        function fireEvents() {
            t.app.graphicsDevice.fire('devicerestored');
            t.app.assets.fire('load');
            t.canvas.dispatchEvent({ type: 'wheel' });
            t.canvas.dispatchEvent({ type: 'pointermove', buttons: 0 });
            t.canvas.dispatchEvent({ type: 'pointermove', buttons: 1 });
        }
        for (const mode of ['demand', 'manual', 'demand'] as const) {
            scheduler.setMode(mode);
            invalidate.mockClear();
            fireEvents();
            expect(invalidate.mock.calls).toEqual(mode === 'demand' ? [[1], [1], [2], [2]] : []);
        }
        scheduler.dispose();
        invalidate.mockClear();
        fireEvents();
        expect(invalidate).not.toHaveBeenCalled();
        await t.unmount();
    });

    it('9. handles re-entrant FrameLoopManager unsubscribe in same frame and multi-arg useAppEvent with latest closure', async () => {
        const t = createTestRoot({ strictMode });
        const manager = getFrameLoopManager(t.app);

        const log: string[] = [];
        let unsub2: (() => void) | null = null;

        const unsub1 = manager.subscribe(
            'update',
            {
                current: () => {
                    log.push('cb1');
                    unsub2?.();
                }
            },
            0
        );
        unsub2 = manager.subscribe(
            'update',
            {
                current: () => {
                    log.push('cb2');
                }
            },
            10
        );
        const unsub3 = manager.subscribe(
            'update',
            {
                current: () => {
                    log.push('cb3');
                }
            },
            20
        );

        // Single stepFrame: cb1 unsubscribes cb2 -> cb2 MUST NOT run in this same frame, cb3 MUST still run
        t.stepFrame(1 / 60);
        expect(log).toEqual(['cb1', 'cb3']);

        // Second stepFrame: compacted cleanly, still only cb1 and cb3
        log.length = 0;
        t.stepFrame(1 / 60);
        expect(log).toEqual(['cb1', 'cb3']);

        unsub1();
        unsub3();

        // useAppEvent: multi-arg delivery + latest closure without re-subscribing
        const received: unknown[][] = [];
        const onSpy = vi.spyOn(t.app, 'on');
        const offSpy = vi.spyOn(t.app, 'off');

        function EventListener({ tag }: { tag: string }) {
            useAppEvent('custom', (a: number, b: string, c: boolean) => {
                received.push([tag, a, b, c]);
            });
            return null;
        }

        await t.render(createElement(EventListener, { tag: 'v1' }));
        const onCallsAfterMount = onSpy.mock.calls.filter(([evt]) => evt === 'custom').length;
        const offCallsAfterMount = offSpy.mock.calls.filter(([evt]) => evt === 'custom').length;

        t.app.fire('custom', 1, 'two', true);
        expect(received).toEqual([['v1', 1, 'two', true]]);

        // Re-render with new inline closure -> MUST NOT re-subscribe (no extra on/off calls)
        await t.rerender(createElement(EventListener, { tag: 'v2' }));
        expect(onSpy.mock.calls.filter(([evt]) => evt === 'custom').length).toBe(onCallsAfterMount);
        expect(offSpy.mock.calls.filter(([evt]) => evt === 'custom').length).toBe(offCallsAfterMount);

        t.app.fire('custom', 42, 'updated', false);
        expect(received).toEqual([
            ['v1', 1, 'two', true],
            ['v2', 42, 'updated', false]
        ]);

        await t.unmount();
    });

    it('10. restores adopted GLB entity & component baselines on unmount without destroying entity or removing component', async () => {
        const t = createTestRoot({ strictMode });

        const glbEntity = new Entity('glbLight', t.app);
        glbEntity.setLocalPosition(3, 4, 5);
        glbEntity.addComponent('light', {
            type: 'point',
            intensity: 1.5,
            color: new Color(0.2, 0.4, 0.6)
        });
        t.app.root.addChild(glbEntity);

        await t.render(
            el(
                HOST_ENTITY,
                {
                    __owned: false,
                    __resolveEntity: () => glbEntity,
                    position: [10, 20, 30]
                },
                el(HOST_COMPONENT, {
                    __system: 'light',
                    intensity: 5,
                    color: '#ff0000'
                })
            )
        );

        expect(glbEntity.getLocalPosition()).toEqual(new Vec3(10, 20, 30));
        expect(glbEntity.light?.intensity).toBe(5);
        expect(glbEntity.light?.color.r).toBeCloseTo(1);
        expect(glbEntity.light?.color.g).toBeCloseTo(0);
        expect(glbEntity.light?.color.b).toBeCloseTo(0);

        // Unmount the React tree -> must restore baselines without destroying entity or removing light
        await t.rerender(null);

        expect((glbEntity as unknown as { _destroyed?: boolean })._destroyed).not.toBe(true);
        expect(glbEntity.parent).toBe(t.app.root);
        expect(glbEntity.light).toBeDefined();
        expect(glbEntity.light?.intensity).toBeCloseTo(1.5);
        expect(glbEntity.light?.color.r).toBeCloseTo(0.2);
        expect(glbEntity.light?.color.g).toBeCloseTo(0.4);
        expect(glbEntity.light?.color.b).toBeCloseTo(0.6);
        const restoredPos = glbEntity.getLocalPosition();
        expect(restoredPos.x).toBeCloseTo(3);
        expect(restoredPos.y).toBeCloseTo(4);
        expect(restoredPos.z).toBeCloseTo(5);

        await t.unmount();
    });

    it('11. throws on raw text in 3D tree and warns once in __DEV__ for read-only getters, methods, and typo props', async () => {
        // 11a. Raw text guard
        const tText = createTestRoot({ strictMode });
        try {
            let textErr: unknown = null;
            try {
                await tText.render(el(HOST_ENTITY, { name: 'textTrap' }, 'hello 3d world'));
            } catch (err) {
                textErr = err;
            }
            expect(textErr).toBeInstanceOf(Error);
            expect((textErr as Error).message).toContain('hello 3d world');
            expect((textErr as Error).message).toContain('<Element');
        } finally {
            await tText.unmount();
        }

        // 11b. Read-only getter, method prop, and typo prop warnOnce without crashing
        resetWarningsForTests();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const t = createTestRoot({ strictMode });
        const entityRef = { current: null as Entity | null };

        await t.render(
            el(
                HOST_ENTITY,
                {
                    name: 'validationHost',
                    forward: new Vec3(0, 0, 1), // read-only getter on GraphNode
                    destroy: 'not-a-function', // method on Entity
                    ref: entityRef
                },
                el(HOST_COMPONENT, {
                    __system: 'light',
                    intensit: 3 // distance-1 typo for "intensity"
                }),
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'text',
                    aabb: { fake: true } // read-only getter on ElementComponent
                })
            )
        );

        // Method was NOT clobbered
        expect(typeof entityRef.current?.destroy).toBe('function');

        const messages = warnSpy.mock.calls.map((args) => String(args[0]));
        expect(messages.some((m) => m.includes('forward') && m.includes('read-only'))).toBe(true);
        expect(messages.some((m) => m.includes('aabb') && m.includes('read-only'))).toBe(true);
        expect(messages.some((m) => m.includes('destroy') && m.includes('method'))).toBe(true);
        expect(messages.some((m) => m.includes('intensit') && m.includes('Did you mean "intensity"'))).toBe(true);

        const countBeforeSecondMount = warnSpy.mock.calls.length;

        // Mounting a second entity/light with the exact same bad props MUST be deduplicated by warnOnce
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'validationHost', forward: new Vec3(0, 0, 1), destroy: 'not-a-function', ref: entityRef },
                el(HOST_COMPONENT, { __system: 'light', intensit: 3 }),
                el(
                    HOST_ENTITY,
                    { name: 'validationHost2', forward: new Vec3(1, 0, 0), destroy: 'still-not-a-fn' },
                    el(HOST_COMPONENT, { __system: 'light', intensit: 9 })
                )
            )
        );

        expect(warnSpy.mock.calls.length).toBe(countBeforeSecondMount);

        await t.unmount();
    });

    it('12. handles deeply frozen props safely when PlayCanvas mutates component init data', async () => {
        const t = createTestRoot({ strictMode });
        const renderRef = { current: null as RenderComponent | null };
        const collisionRef = { current: null as CollisionComponent | null };
        const gsplatRef = { current: null as GSplatComponent | null };

        const frozenRenderProps = Object.freeze({
            __system: 'render',
            type: 'box',
            layers: Object.freeze([0]),
            ref: renderRef
        });
        const frozenCollisionProps = Object.freeze({
            __system: 'collision',
            type: 'box',
            halfExtents: Object.freeze([1, 2, 3]),
            ref: collisionRef
        });
        const frozenGSplatProps = Object.freeze({
            __system: 'gsplat',
            layers: Object.freeze([0]),
            ref: gsplatRef
        });

        await expect(
            t.render(
                el(
                    HOST_ENTITY,
                    { name: 'frozenHost' },
                    el(HOST_COMPONENT, frozenRenderProps as unknown as Record<string, unknown>),
                    el(HOST_COMPONENT, frozenCollisionProps as unknown as Record<string, unknown>),
                    el(HOST_COMPONENT, frozenGSplatProps as unknown as Record<string, unknown>)
                )
            )
        ).resolves.toBeUndefined();

        expect(renderRef.current?.type).toBe('box');
        expect(renderRef.current?.layers).toEqual([0]);
        expect(collisionRef.current?.halfExtents).toEqual(new Vec3(1, 2, 3));
        expect(gsplatRef.current?.layers).toEqual([0]);

        await t.unmount();
    });

    it('13. enforces GSplat.unified toggle semantics, Screen.screenSpace before scaleMode, and Render.material priority', async () => {
        const t = createTestRoot({ strictMode });
        const gsplatRef = { current: null as GSplatComponent | null };
        const screenRef = { current: null as ScreenComponent | null };
        const renderRef = { current: null as RenderComponent | null };
        const customMat = new StandardMaterial();

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'priorityHost' },
                el(HOST_COMPONENT, { __system: 'gsplat', ref: gsplatRef }),
                // Intentionally pass scaleMode BEFORE screenSpace to prove priority ordering
                el(HOST_COMPONENT, {
                    __system: 'screen',
                    scaleMode: 'blend',
                    screenSpace: true,
                    referenceResolution: [1920, 1080],
                    ref: screenRef
                }),
                // Intentionally pass type BEFORE material to prove material applies at priority 0
                el(HOST_COMPONENT, {
                    __system: 'render',
                    type: 'box',
                    material: customMat,
                    ref: renderRef
                })
            )
        );

        const gsplat = gsplatRef.current!;
        const screen = screenRef.current!;
        const render = renderRef.current!;

        // PlayCanvas 2.24 defaults GSplat.unified to true
        expect(gsplat.unified).toBe(true);
        expect(gsplat.enabled).toBe(true);

        // Screen.screenSpace ran before scaleMode -> scaleMode stayed 'blend'
        expect(screen.screenSpace).toBe(true);
        expect(screen.scaleMode).toBe('blend');
        expect(screen.referenceResolution.x).toBe(1920);
        expect(screen.referenceResolution.y).toBe(1080);

        // Render.material ran at priority 0 -> meshInstances created with customMat directly
        expect(render.material).toBe(customMat);
        expect(render.meshInstances.length).toBeGreaterThan(0);
        for (const mi of render.meshInstances) {
            expect(mi.material).toBe(customMat);
        }

        // Toggle GSplat.unified post-mount while enabled -> disables, updates unified, re-enables
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'priorityHost' },
                el(HOST_COMPONENT, { __system: 'gsplat', unified: false, ref: gsplatRef }),
                el(HOST_COMPONENT, {
                    __system: 'screen',
                    scaleMode: 'blend',
                    screenSpace: true,
                    referenceResolution: [1920, 1080],
                    ref: screenRef
                }),
                el(HOST_COMPONENT, {
                    __system: 'render',
                    type: 'box',
                    material: customMat,
                    ref: renderRef
                })
            )
        );

        expect(gsplat.unified).toBe(false);
        expect(gsplat.enabled).toBe(true);

        // Toggle GSplat.unified while disabled -> MUST remain disabled!
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'priorityHost' },
                el(HOST_COMPONENT, { __system: 'gsplat', unified: false, enabled: false, ref: gsplatRef })
            )
        );
        expect(gsplat.enabled).toBe(false);

        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'priorityHost' },
                el(HOST_COMPONENT, { __system: 'gsplat', unified: true, enabled: false, ref: gsplatRef })
            )
        );
        expect(gsplat.unified).toBe(true);
        expect(gsplat.enabled).toBe(false);

        customMat.destroy();
        await t.unmount();
    });
});

// Extra adversarial edge cases probing subtle Phase 1 invariants
describe('Adversarial Phase 1 Extra Edge Cases', () => {
    it('supports Quat instance prop directly when swapping from rotation in same commit', async () => {
        const t = createTestRoot({ strictMode: true });
        const entityRef = { current: null as Entity | null };

        await t.render(el(HOST_ENTITY, { name: 'quatEntity', rotation: [0, 180, 0], ref: entityRef }));
        const targetQ = new Quat().setFromEulerAngles(45, 30, 15);

        await t.rerender(el(HOST_ENTITY, { name: 'quatEntity', quaternion: targetQ, ref: entityRef }));
        const actual = entityRef.current!.getLocalRotation();
        expect(actual.equals(targetQ)).toBe(true);

        await t.unmount();
    });

    it('isolates duplicate React component and script owners so orphaned duplicates never mutate or remove the primary owner', async () => {
        resetWarningsForTests();
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const t = createTestRoot({ strictMode: true });

        class DupScript extends Script {
            static scriptName = 'dupScript';
            speed = 1;
        }

        const entityRef = { current: null as Entity | null };
        const light1Ref = { current: null as LightComponent | null };
        const script1Ref = { current: null as DupScript | null };

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'dupHost', ref: entityRef },
                el(HOST_COMPONENT, { key: 'l1', __system: 'light', intensity: 2, ref: light1Ref }),
                el(HOST_COMPONENT, { key: 'l2', __system: 'light', intensity: 99 }),
                el(HOST_SCRIPT, { key: 's1', __script: DupScript, speed: 5, ref: script1Ref }),
                el(HOST_SCRIPT, { key: 's2', __script: DupScript, speed: 999 })
            )
        );

        expect(light1Ref.current?.intensity).toBe(2);
        expect(script1Ref.current?.speed).toBe(5);
        expect(warnSpy).toHaveBeenCalled();

        // Updating orphaned duplicates must NOT mutate primary owners
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'dupHost', ref: entityRef },
                el(HOST_COMPONENT, { key: 'l1', __system: 'light', intensity: 2, ref: light1Ref }),
                el(HOST_COMPONENT, { key: 'l2', __system: 'light', intensity: 500 }),
                el(HOST_SCRIPT, { key: 's1', __script: DupScript, speed: 5, ref: script1Ref }),
                el(HOST_SCRIPT, { key: 's2', __script: DupScript, speed: 1234 })
            )
        );
        expect(light1Ref.current?.intensity).toBe(2);
        expect(script1Ref.current?.speed).toBe(5);

        // Unmounting orphaned duplicates must NOT remove primary owners
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'dupHost', ref: entityRef },
                el(HOST_COMPONENT, { key: 'l1', __system: 'light', intensity: 2, ref: light1Ref }),
                el(HOST_SCRIPT, { key: 's1', __script: DupScript, speed: 5, ref: script1Ref })
            )
        );
        expect(entityRef.current?.light).toBe(light1Ref.current);
        expect(entityRef.current?.script?.scripts.length).toBe(1);

        await t.unmount();
    });

    it('handles dynamic script insertion before existing scripts and full order reversal', async () => {
        const t = createTestRoot({ strictMode: true });

        class S1 extends Script {
            static scriptName = 's1';
        }
        class S2 extends Script {
            static scriptName = 's2';
        }
        class S3 extends Script {
            static scriptName = 's3';
        }

        const entityRef = { current: null as Entity | null };
        const names = () =>
            entityRef.current?.script?.scripts.map((s) => (s.constructor as { scriptName?: string }).scriptName) ?? [];

        await t.render(
            el(HOST_ENTITY, { name: 'dynScripts', ref: entityRef }, el(HOST_SCRIPT, { key: '2', __script: S2 }))
        );
        expect(names()).toEqual(['s2']);

        // Dynamically insert S1 BEFORE S2
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'dynScripts', ref: entityRef },
                el(HOST_SCRIPT, { key: '1', __script: S1 }),
                el(HOST_SCRIPT, { key: '2', __script: S2 })
            )
        );
        expect(names()).toEqual(['s1', 's2']);

        // Dynamically insert S3 in the MIDDLE [S1, S3, S2]
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'dynScripts', ref: entityRef },
                el(HOST_SCRIPT, { key: '1', __script: S1 }),
                el(HOST_SCRIPT, { key: '3', __script: S3 }),
                el(HOST_SCRIPT, { key: '2', __script: S2 })
            )
        );
        expect(names()).toEqual(['s1', 's3', 's2']);

        // Full reversal to [S2, S3, S1]
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'dynScripts', ref: entityRef },
                el(HOST_SCRIPT, { key: '2', __script: S2 }),
                el(HOST_SCRIPT, { key: '3', __script: S3 }),
                el(HOST_SCRIPT, { key: '1', __script: S1 })
            )
        );
        expect(names()).toEqual(['s2', 's3', 's1']);

        await t.unmount();
    });

    it('restores preexisting disabled state, tags, and rotation on adopted GLB entities and components on unmount', async () => {
        const t = createTestRoot({ strictMode: true });

        const glb = new Entity('glbDisabled', t.app);
        glb.setLocalEulerAngles(0, 90, 0);
        glb.tags.add('glb-origin');
        glb.addComponent('light', { type: 'directional', intensity: 0.75, enabled: false });
        glb.enabled = false;
        t.app.root.addChild(glb);

        await t.render(
            el(
                HOST_ENTITY,
                {
                    __owned: false,
                    __resolveEntity: () => glb,
                    enabled: true,
                    rotation: [0, 180, 0],
                    tags: ['react-override']
                },
                el(HOST_COMPONENT, { __system: 'light', enabled: true, intensity: 4 })
            )
        );

        expect(glb.enabled).toBe(true);
        expect(glb.light?.enabled).toBe(true);
        expect(glb.light?.intensity).toBe(4);
        expect(glb.tags.list()).toEqual(['react-override']);

        await t.rerender(null);

        expect(glb.enabled).toBe(false);
        expect(glb.light?.enabled).toBe(false);
        expect(glb.light?.intensity).toBeCloseTo(0.75);
        expect(glb.getLocalEulerAngles().y).toBeCloseTo(90, 2);
        expect(glb.tags.list()).toEqual(['glb-origin']);

        await t.unmount();
    });

    it('keeps initial-hidden <Activity mode="hidden"> subtrees and dynamically added hidden children disabled until revealed', async () => {
        const t = createTestRoot({ strictMode: true });
        let initCount = 0;

        class HiddenInitScript extends Script {
            static scriptName = 'hiddenInitScript';
            initialize() {
                initCount++;
            }
        }

        await t.render(
            createElement(
                Activity,
                { mode: 'hidden' },
                el(HOST_ENTITY, { name: 'initHidden' }, el(HOST_SCRIPT, { __script: HiddenInitScript }))
            )
        );

        const initHidden = t.app.root.findByName('initHidden') as Entity | null;
        expect(initHidden).not.toBeNull();
        expect(initHidden!.enabled).toBe(false);
        expect(initCount).toBe(0);

        // Dynamically add a second entity while Activity is still hidden
        await t.rerender(
            createElement(
                Activity,
                { mode: 'hidden' },
                el(HOST_ENTITY, { name: 'initHidden' }, el(HOST_SCRIPT, { __script: HiddenInitScript })),
                el(HOST_ENTITY, { name: 'addedWhileHidden' })
            )
        );

        const addedWhileHidden = t.app.root.findByName('addedWhileHidden') as Entity | null;
        expect(addedWhileHidden).not.toBeNull();
        expect(addedWhileHidden!.enabled).toBe(false);
        expect(initCount).toBe(0);

        // Reveal -> both activate and script initializes once
        await t.rerender(
            createElement(
                Activity,
                { mode: 'visible' },
                el(HOST_ENTITY, { name: 'initHidden' }, el(HOST_SCRIPT, { __script: HiddenInitScript })),
                el(HOST_ENTITY, { name: 'addedWhileHidden' })
            )
        );

        expect(initHidden!.enabled).toBe(true);
        expect(addedWhileHidden!.enabled).toBe(true);
        expect(initCount).toBe(1);

        await t.unmount();
    });

    it('handles Element.type switch with simultaneous base-key removal & update, frozen prop updates, and batched Collision updates', async () => {
        const t = createTestRoot({ strictMode: true });
        const elemRef = { current: null as ElementComponent | null };
        const renderRef = { current: null as RenderComponent | null };
        const colRef = { current: null as CollisionComponent | null };

        const frozenRender1 = Object.freeze({
            __system: 'render',
            type: 'box',
            layers: Object.freeze([0]),
            ref: renderRef
        });

        await t.render(
            el(
                HOST_ENTITY,
                { name: 'comboHost' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'text',
                    width: 250,
                    height: 120,
                    text: 'before',
                    ref: elemRef
                }),
                el(HOST_COMPONENT, frozenRender1 as unknown as Record<string, unknown>),
                el(HOST_COMPONENT, {
                    __system: 'collision',
                    type: 'box',
                    halfExtents: [1, 1, 1],
                    ref: colRef
                })
            )
        );

        const frozenRender2 = Object.freeze({
            __system: 'render',
            type: 'sphere',
            layers: Object.freeze([0, 1]),
            ref: renderRef
        });

        // Switch element type while simultaneously updating width (baseKey) and removing height (baseKey)
        await t.rerender(
            el(
                HOST_ENTITY,
                { name: 'comboHost' },
                el(HOST_COMPONENT, {
                    __system: 'element',
                    type: 'image',
                    width: 400,
                    ref: elemRef
                }),
                el(HOST_COMPONENT, frozenRender2 as unknown as Record<string, unknown>),
                el(HOST_COMPONENT, {
                    __system: 'collision',
                    type: 'sphere',
                    radius: 2.5,
                    linearOffset: [1, 2, 3],
                    ref: colRef
                })
            )
        );

        expect(elemRef.current?.type).toBe('image');
        expect(elemRef.current?.width).toBe(400);
        // height restored to PlayCanvas default (32)
        expect(elemRef.current?.height).toBe(32);

        expect(renderRef.current?.type).toBe('sphere');
        expect(renderRef.current?.layers).toEqual([0, 1]);

        expect(colRef.current?.type).toBe('sphere');
        expect(colRef.current?.radius).toBe(2.5);
        expect(colRef.current?.linearOffset).toEqual(new Vec3(1, 2, 3));

        await t.unmount();
    });
});
