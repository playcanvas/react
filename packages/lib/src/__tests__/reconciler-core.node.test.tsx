import { Entity, Script, StandardMaterial } from 'playcanvas';
import type { CameraComponent, LightComponent, SoundComponent, SoundSlot } from 'playcanvas';
import { Activity, Suspense, createElement, use } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
    Component,
    Entity as SceneEntity,
    HOST_COMPONENT,
    HOST_ENTITY,
    HOST_RESOURCE,
    HOST_SCRIPT,
    HOST_SINGLETON,
    HOST_SUBITEM,
    Light,
    Resource,
    createPortal
} from '../core.ts';
import type { SubItemAdapter } from '../core.ts';
import { createTestRoot } from '../testing.ts';

function el(type: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    return createElement(type as never, props, ...(children as never[]));
}

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Reconciler Core ($label)', ({ strictMode }) => {
    it('moves keyed portal children without replacing them or touching the target', async () => {
        const t = createTestRoot({ strictMode });
        const target = new Entity('target', t.app);
        t.app.root.addChild(target);
        const draw = (...names: string[]) =>
            t.render(
                createPortal(
                    names.map((name) => <SceneEntity key={name} name={name} />),
                    target
                )
            );
        await draw('a', 'b', 'c');
        const [a, b, c] = target.children;
        await draw('b', 'a', 'c');
        expect(target.children[0]).toBe(b);
        expect(target.children[1]).toBe(a);
        await draw('c', 'b', 'a');
        expect(target.children[0]).toBe(c);
        expect(target.children[2]).toBe(a);
        await t.render(null);
        expect(target.children).toHaveLength(0);
        expect(target.parent).toBe(t.app.root);
        await t.unmount();
    });

    it('switches generic component systems and cleans up the previous ref', async () => {
        const t = createTestRoot({ strictMode });
        const ref = { current: null as Entity | null };
        const cleanup = vi.fn();
        await t.render(
            <SceneEntity ref={ref}>
                <Component type="audiolistener" ref={() => cleanup} />
            </SceneEntity>
        );
        const entity = ref.current!;
        expect(entity.audiolistener).toBeTruthy();
        cleanup.mockClear();
        await t.render(
            <SceneEntity ref={ref}>
                <Component type="camera" />
            </SceneEntity>
        );
        expect(ref.current).toBe(entity);
        expect(entity.audiolistener).toBeFalsy();
        expect(entity.camera).toBeTruthy();
        expect(cleanup).toHaveBeenCalledTimes(1);
        await t.unmount();
    });

    it('leaves an external replacement in place when a portal component unmounts', async () => {
        const t = createTestRoot({ strictMode });
        const lamp = new Entity('lamp', t.app);
        t.app.root.addChild(lamp);
        await t.render(createPortal(<Light />, lamp));
        expect(lamp.light).toBeDefined();
        lamp.removeComponent('light');
        const replacement = lamp.addComponent('light')!;
        await t.render(null);
        expect(lamp.light).toBe(replacement);
        await t.unmount();
    });

    it('respects remove on an adopted component across Activity hide and reveal', async () => {
        const t = createTestRoot({ strictMode });
        const lamp = new Entity('lamp', t.app);
        t.app.root.addChild(lamp);
        const light = lamp.addComponent('light', { enabled: true })!;
        const draw = (mode: 'visible' | 'hidden', remove: boolean) =>
            t.render(
                createPortal(
                    <Activity mode={mode}>
                        <Light remove={remove} />
                    </Activity>,
                    lamp
                )
            );
        await draw('visible', true);
        expect(light.enabled).toBe(false);
        await draw('hidden', true);
        await draw('visible', true);
        expect(lamp.light).toBe(light);
        expect(light.enabled).toBe(false);
        await draw('visible', false);
        expect(light.enabled).toBe(true);
        await draw('hidden', true);
        await t.render(null);
        expect(light.enabled).toBe(true);
        await t.unmount();
    });

    it('never restores a disposed resource when overlapping slot assignments unmount out of order', async () => {
        const t = createTestRoot({ strictMode });
        const parent = { slot: 'authored' };
        const dispose = vi.fn();
        const draw = (...values: string[]) =>
            t.render(
                <Resource construct={() => parent}>
                    {values.map((value) => (
                        <Resource key={value} construct={() => value} attach="slot" dispose={dispose} />
                    ))}
                </Resource>
            );
        await draw('a', 'b', 'c');
        await draw('a', 'c');
        expect(parent.slot).toBe('c');
        await draw('a');
        expect(parent.slot).toBe('a');
        await draw();
        expect(parent.slot).toBe('authored');
        expect(dispose.mock.calls).toEqual([['b'], ['c'], ['a']]);
        await t.unmount();
    });

    it('batches child attachment changes and leaves script-owned replacements intact', async () => {
        const t = createTestRoot({ strictMode });
        const parent = { first: 'original', second: 'original' };
        const refresh = vi.fn();
        const cleanup = vi.fn();
        const callback = () => cleanup;
        const draw = (swap: boolean) =>
            t.render(
                <Resource construct={() => parent} afterUpdate={refresh}>
                    <Resource construct={() => 0} input={swap} attach={swap ? 'second' : 'first'} />
                    <Resource construct={() => 'extra'} attach={swap ? undefined : callback} />
                </Resource>
            );
        await draw(false);
        expect(parent.first).toBe(0);
        parent.first = 'script';
        refresh.mockClear();
        await draw(true);
        expect(parent).toEqual({ first: 'script', second: 0 });
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(refresh).toHaveBeenCalledTimes(1);
        await t.render(null);
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(parent.second).toBe('original');
        expect(cleanup).toHaveBeenCalledTimes(1);
        await t.unmount();
    });

    it('mounts all 6 host archetypes top-down, attaches frame-1 refs + React 19 cleanups, and cleans up on unmount', async () => {
        const t = createTestRoot({ strictMode });
        let cameraSeenInScriptInit: CameraComponent | undefined;

        class CameraInspectorScript extends Script {
            static scriptName = 'cameraInspectorScript';
            speed = 1;
            initialize() {
                cameraSeenInScriptInit = this.entity.camera;
            }
        }

        const slotAdapter: SubItemAdapter<SoundComponent, SoundSlot> = {
            attach(sound, props) {
                return sound.addSlot(String(props.name), {
                    autoPlay: Boolean(props.autoPlay),
                    volume: typeof props.volume === 'number' ? props.volume : 1
                }) as SoundSlot;
            },
            update(slot, _sound, prevProps, nextProps) {
                if (prevProps.volume !== nextProps.volume && typeof nextProps.volume === 'number') {
                    slot.volume = nextProps.volume;
                    return true;
                }
                return false;
            },
            detach(_slot, sound, node) {
                sound.removeSlot(String(node.props.name));
            }
        };

        const entityRefs: (Entity | null)[] = [];
        const entityCleanups: string[] = [];
        const camRef = { current: null as CameraComponent | null };
        const scriptRef = { current: null as CameraInspectorScript | null };
        const slotRef = { current: null as SoundSlot | null };
        const matRef = { current: null as StandardMaterial | null };
        const singletonRef = { current: null as unknown };

        let matUpdateCalls = 0;
        let matDisposeCalls = 0;

        await t.render(
            el(
                HOST_ENTITY,
                {
                    name: 'hero',
                    position: [1, 2, 3],
                    ref: (instance: Entity | null) => {
                        entityRefs.push(instance);
                        return () => {
                            entityCleanups.push(instance?.name ?? 'null');
                        };
                    }
                },
                // Script intentionally placed BEFORE Camera to verify Pass 1 (components) runs before Pass 3 (scripts)
                el(HOST_SCRIPT, {
                    __script: CameraInspectorScript,
                    speed: 5,
                    ref: scriptRef
                }),
                el(HOST_COMPONENT, {
                    __system: 'camera',
                    fov: 60,
                    ref: camRef
                }),
                el(
                    HOST_COMPONENT,
                    { __system: 'sound', positional: true },
                    el(HOST_SUBITEM, {
                        __adapter: slotAdapter,
                        name: 'hum',
                        volume: 0.4,
                        ref: slotRef
                    })
                ),
                el(
                    HOST_COMPONENT,
                    { __system: 'render', type: 'box' },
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
                        __attach: (renderComp: { material: StandardMaterial | null }, mat: StandardMaterial) => {
                            renderComp.material = mat;
                            return () => {
                                renderComp.material = null;
                            };
                        },
                        diffuse: '#ff0000',
                        ref: matRef
                    })
                ),
                el(HOST_SINGLETON, {
                    __slot: 'fog',
                    type: 'linear',
                    start: 5,
                    end: 50,
                    ref: singletonRef
                })
            )
        );

        const hero = t.app.root.findByName('hero') as Entity;
        expect(hero).toBeInstanceOf(Entity);
        expect(hero.enabled).toBe(true);
        expect(hero.getLocalPosition().x).toBe(1);
        expect(hero.getLocalPosition().y).toBe(2);
        expect(hero.getLocalPosition().z).toBe(3);

        // Frame-1 refs attached for all 6 archetypes
        expect(entityRefs.at(-1)).toBe(hero);
        expect(camRef.current).toBe(hero.camera);
        expect(camRef.current?.fov).toBe(60);
        expect(scriptRef.current).toBeInstanceOf(CameraInspectorScript);
        expect(scriptRef.current?.speed).toBe(5);
        expect(cameraSeenInScriptInit).toBe(hero.camera);
        expect(slotRef.current).toBe(hero.sound?.slot('hum'));
        expect(slotRef.current?.volume).toBe(0.4);
        expect(matRef.current).toBeInstanceOf(StandardMaterial);
        expect(matUpdateCalls).toBeGreaterThanOrEqual(1);
        expect(singletonRef.current).toBe(t.app.scene.fog);
        expect(t.app.scene.fog.start).toBe(5);
        expect(t.app.scene.fog.end).toBe(50);

        const initialFogType = t.app.scene.fog.type;
        expect(initialFogType).toBe('linear');

        // Unmount everything
        await t.render(null);

        expect(t.app.root.findByName('hero')).toBeNull();
        expect(entityCleanups.length).toBeGreaterThanOrEqual(1);
        expect(matDisposeCalls).toBe(1);
        // Fog singleton restored to original defaults
        expect(t.app.scene.fog.type).toBe('none');

        await t.unmount();
    });

    it('leaks zero PlayCanvas entities or GPU resources on aborted Suspense renders', async () => {
        const t = createTestRoot({ strictMode });
        let resolvePromise!: (val: string) => void;
        const pending = new Promise<string>((r) => {
            resolvePromise = r;
        });

        let materialConstructed = 0;

        function SuspendedBranch() {
            const label = use(pending);
            return el(HOST_ENTITY, { name: label });
        }

        function Tree({ showSuspended }: { showSuspended: boolean }) {
            if (!showSuspended) {
                return el(HOST_ENTITY, { name: 'ready' });
            }
            return createElement(
                Suspense,
                { fallback: el(HOST_ENTITY, { name: 'fallback-entity' }) },
                // Sibling entity rendered during completeWork before SuspendedBranch suspends!
                el(
                    HOST_ENTITY,
                    { name: 'never-committed' },
                    el(HOST_RESOURCE, {
                        __construct: () => {
                            materialConstructed++;
                            return new StandardMaterial();
                        },
                        __dispose: (m: StandardMaterial) => m.destroy()
                    })
                ),
                createElement(SuspendedBranch)
            );
        }

        await t.render(createElement(Tree, { showSuspended: true }));

        // Only fallback committed; the sibling in the suspended subtree must NOT have materialized!
        expect(t.app.root.findByName('fallback-entity')).not.toBeNull();
        expect(t.app.root.findByName('never-committed')).toBeNull();
        expect(materialConstructed).toBe(0);

        // Abort the suspended branch completely without ever resolving it
        await t.render(createElement(Tree, { showSuspended: false }));
        expect(t.app.root.findByName('ready')).not.toBeNull();
        expect(t.app.root.findByName('fallback-entity')).toBeNull();
        expect(t.app.root.findByName('never-committed')).toBeNull();
        expect(materialConstructed).toBe(0);

        resolvePromise('late');
        await t.unmount();
    });

    it('preserves exact sibling order in insertBefore even when SpriteComponent injects hidden GraphNodes', async () => {
        const t = createTestRoot({ strictMode });

        function Scene({ order }: { order: string[] }) {
            return el(
                HOST_ENTITY,
                { name: 'container' },
                // SpriteComponent injects an internal hidden GraphNode into container.children!
                el(HOST_COMPONENT, { __system: 'sprite', type: 'simple' }),
                ...order.map((name) => el(HOST_ENTITY, { key: name, name }))
            );
        }

        await t.render(createElement(Scene, { order: ['a', 'b', 'c'] }));
        const container = t.app.root.findByName('container') as Entity;
        const getNamedChildren = () =>
            container.children.map((c) => c.name).filter((n) => n === 'a' || n === 'b' || n === 'c');

        expect(getNamedChildren()).toEqual(['a', 'b', 'c']);

        // Reorder multiple ways (insert before first, middle, swap)
        await t.render(createElement(Scene, { order: ['c', 'a', 'b'] }));
        expect(getNamedChildren()).toEqual(['c', 'a', 'b']);

        await t.render(createElement(Scene, { order: ['b', 'c', 'a'] }));
        expect(getNamedChildren()).toEqual(['b', 'c', 'a']);

        await t.unmount();
    });

    it('hides entities & components with <Activity mode="hidden"> without firing Script.initialize() or autoPlay, and restores userEnabled when visible', async () => {
        const t = createTestRoot({ strictMode });
        const initSpy = vi.fn();
        const playSpy = vi.fn();

        class InitTrackedScript extends Script {
            static scriptName = 'initTrackedScript';
            initialize() {
                initSpy();
            }
        }

        const autoPlayAdapter: SubItemAdapter<SoundComponent, SoundSlot> = {
            attach(sound, props) {
                const slot = sound.addSlot('sfx', { autoPlay: Boolean(props.autoPlay) }) as SoundSlot;
                // PlayCanvas SoundComponent fires slot.play() when entity becomes enabled in hierarchy
                const origPlay = slot.play.bind(slot);
                slot.play = (...args: Parameters<typeof origPlay>) => {
                    playSpy();
                    return origPlay(...args);
                };
                return slot;
            },
            detach(_slot, sound) {
                sound.removeSlot('sfx');
            }
        };

        function App({ mode, userEnabled }: { mode: 'visible' | 'hidden'; userEnabled: boolean }) {
            return createElement(
                Activity,
                { mode },
                el(
                    HOST_ENTITY,
                    { name: 'gated', enabled: userEnabled },
                    el(HOST_COMPONENT, { __system: 'light', type: 'point' }),
                    el(
                        HOST_COMPONENT,
                        { __system: 'sound' },
                        el(HOST_SUBITEM, { __adapter: autoPlayAdapter, autoPlay: true })
                    ),
                    el(HOST_SCRIPT, { __script: InitTrackedScript })
                )
            );
        }

        // Mount initially hidden
        await t.render(createElement(App, { mode: 'hidden', userEnabled: true }));
        const gated = t.app.root.findByName('gated') as Entity;
        expect(gated).toBeInstanceOf(Entity);
        expect(gated.enabled).toBe(false);
        expect(initSpy).not.toHaveBeenCalled();
        expect(playSpy).not.toHaveBeenCalled();

        // Update userEnabled to false while still hidden
        await t.render(createElement(App, { mode: 'hidden', userEnabled: false }));
        expect(gated.enabled).toBe(false);

        // Switch Activity to visible: entity must respect userEnabled=false!
        await t.render(createElement(App, { mode: 'visible', userEnabled: false }));
        expect(gated.enabled).toBe(false);
        expect(initSpy).not.toHaveBeenCalled();

        // Now enable entity while visible: Script.initialize() fires!
        await t.render(createElement(App, { mode: 'visible', userEnabled: true }));
        expect(gated.enabled).toBe(true);
        expect(initSpy).toHaveBeenCalledTimes(1);

        // Hide again, then show again
        await t.render(createElement(App, { mode: 'hidden', userEnabled: true }));
        expect(gated.enabled).toBe(false);

        await t.render(createElement(App, { mode: 'visible', userEnabled: true }));
        expect(gated.enabled).toBe(true);

        await t.unmount();
    });

    it('supports createPortal into an existing Entity without destroying the target on unmount', async () => {
        const t = createTestRoot({ strictMode });
        const external = new Entity('glb-bone', t.app);
        t.app.root.addChild(external);

        function Wrapper({ mounted }: { mounted: boolean }) {
            if (!mounted) return null;
            return createPortal(el(HOST_ENTITY, { name: 'portal-hat', position: [0, 2, 0] }), external);
        }

        await t.render(createElement(Wrapper, { mounted: true }));
        expect(external.findByName('portal-hat')).not.toBeNull();
        expect((external.findByName('portal-hat') as Entity).getLocalPosition().y).toBe(2);

        await t.render(createElement(Wrapper, { mounted: false }));

        expect(external.findByName('portal-hat')).toBeNull();
        expect(Boolean((external as unknown as { _destroyed?: boolean })._destroyed)).toBe(false);
        expect(t.app.root.findByName('glb-bone')).toBe(external);

        await t.unmount();
    });

    it('orphans duplicate component owners without mutating or removing the first owner', async () => {
        const t = createTestRoot({ strictMode });
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        const light1Ref = { current: null as LightComponent | null };
        function Scene({ showSecond }: { showSecond: boolean }) {
            return el(
                HOST_ENTITY,
                { name: 'dup-host' },
                el(HOST_COMPONENT, { __system: 'light', type: 'point', intensity: 3, ref: light1Ref }),
                showSecond ? el(HOST_COMPONENT, { __system: 'light', type: 'spot', intensity: 99 }) : null
            );
        }

        await t.render(createElement(Scene, { showSecond: true }));
        expect(light1Ref.current?.type).toBe('point');
        expect(light1Ref.current?.intensity).toBe(3);

        // Unmounting the orphaned duplicate must leave the first owner untouched
        await t.render(createElement(Scene, { showSecond: false }));
        const host = t.app.root.findByName('dup-host') as Entity;
        expect(host.light).toBe(light1Ref.current);
        expect(host.light?.intensity).toBe(3);

        warnSpy.mockRestore();
        await t.unmount();
    });
});
