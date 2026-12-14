import {
    AnimTrack,
    Asset,
    BoxGeometry,
    Entity as PcEntity,
    MeshInstance,
    Script as PcScript,
    StandardMaterial as PcStandardMaterial,
    createMesh
} from 'playcanvas';
import type * as pc from 'playcanvas';
import type { Mesh } from 'playcanvas';
import { Suspense, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { canonicalCacheKey, getAssetCache } from '../assets/cache.ts';
import { useAsset } from '../assets/hooks.ts';
import { Anim } from '../components/Anim.ts';
import { Collision, Light, RigidBody } from '../components/components.ts';
import { Entity } from '../components/Entity.ts';
import { StandardMaterial } from '../components/Material.ts';
import { Model, Node } from '../components/Model.ts';
import { Script } from '../components/Script.ts';
import { loadAmmo } from '../runtime/physics.ts';
import { PointerManager, createMockPickerBackend } from '../runtime/pointer.ts';
import { createTestRoot } from '../testing.ts';

function buildTwoSlotModelAsset(app: pc.AppBase) {
    const paintMat = new PcStandardMaterial();
    paintMat.name = 'Paint';
    const trimMat = new PcStandardMaterial();
    trimMat.name = 'Trim';

    const mesh = createMesh(app.graphicsDevice, new BoxGeometry());

    const resource = {
        instantiateRenderEntity() {
            const root = new PcEntity('CarRoot', app);

            const body = new PcEntity('Body', app);
            const miPaint = new MeshInstance(mesh as Mesh, paintMat);
            const miTrim = new MeshInstance(mesh as Mesh, trimMat);
            body.addComponent('render', { type: 'asset', meshInstances: [miPaint, miTrim] });
            root.addChild(body);

            const lamp = new PcEntity('Lamp', app);
            lamp.addComponent('light', { type: 'point', intensity: 1.5 });
            root.addChild(lamp);

            return root;
        }
    };

    const asset = new Asset('car.glb', 'container', { url: 'car.glb' });
    asset.resource = resource;
    asset.loaded = true;
    return { asset, paintMat, trimMat };
}

describe('Phase 3 Audit Gate Regressions (Node)', () => {
    it('P0 #2: <Script> mounted alongside <RigidBody>/<Collision> inside adopted <Node> sees physics components in initialize()', async () => {
        await loadAmmo();

        let seenCollision = false;
        let seenRigidBody = false;

        class CarController extends PcScript {
            initialize() {
                seenCollision = Boolean(this.entity.collision);
                seenRigidBody = Boolean(this.entity.rigidbody);
            }
        }

        const t = createTestRoot();
        try {
            const { asset } = buildTwoSlotModelAsset(t.app);

            await t.render(
                createElement(
                    Model,
                    { asset },
                    createElement(
                        Node,
                        { path: 'Body' },
                        createElement(Script, { script: CarController }),
                        createElement(RigidBody, { type: 'dynamic', mass: 1 }),
                        createElement(Collision, { type: 'box' })
                    )
                )
            );

            expect(seenCollision).toBe(true);
            expect(seenRigidBody).toBe(true);
        } finally {
            await t.unmount();
        }
    });

    it('P1 #4: AssetCache re-acquire cancels armed gcTimer and unmounted-while-suspended load evicts after settling', async () => {
        vi.useFakeTimers();
        try {
            const t = createTestRoot();
            try {
                const pendingAssets = new Map<string, pc.Asset>();
                const unloadCounts = new Map<string, number>();

                vi.spyOn(t.app.assets, 'load').mockImplementation((asset: pc.Asset) => {
                    pendingAssets.set(asset.name, asset);
                    const origUnload = asset.unload.bind(asset);
                    vi.spyOn(asset, 'unload').mockImplementation(() => {
                        unloadCounts.set(asset.name, (unloadCounts.get(asset.name) ?? 0) + 1);
                        origUnload();
                    });
                });

                function Consumer({ url }: { url: string }) {
                    useAsset(url, 'json', { gcTime: 100 });
                    return null;
                }

                // 1) Mount & load url-a
                await t.render(
                    createElement(Suspense, { fallback: null }, createElement(Consumer, { url: 'url-a.json' }))
                );
                const assetA = pendingAssets.get('url-a.json')!;
                assetA.resource = { ok: true };
                assetA.loaded = true;
                assetA.fire('load', assetA);
                await t.render(
                    createElement(Suspense, { fallback: null }, createElement(Consumer, { url: 'url-a.json' }))
                );

                // Unmount -> arms 100ms gcTimer; advance 80ms, then re-acquire before expiry
                await t.render(null);
                vi.advanceTimersByTime(80);
                await t.render(
                    createElement(Suspense, { fallback: null }, createElement(Consumer, { url: 'url-a.json' }))
                );
                vi.advanceTimersByTime(200);
                expect(unloadCounts.get('url-a.json') ?? 0).toBe(0);

                // 2) Mount url-b, unmount BEFORE load completes, then resolve load -> must GC!
                await t.render(
                    createElement(Suspense, { fallback: null }, createElement(Consumer, { url: 'url-b.json' }))
                );
                const assetB = pendingAssets.get('url-b.json')!;
                await t.render(null);

                assetB.resource = { leaked: false };
                assetB.loaded = true;
                assetB.fire('load', assetB);

                expect(getAssetCache(t.app).has(canonicalCacheKey('url-b.json', 'json'))).toBe(true);
                vi.advanceTimersByTime(150);
                expect(unloadCounts.get('url-b.json')).toBe(1);
            } finally {
                await t.unmount();
            }
        } finally {
            vi.useRealTimers();
        }
    });

    it('P1 #6 & #7: stacked slot="*" + slot="name:Trim" matches authored Trim, never restores destroyed material, and materialOverrides never clobbers live script swap', async () => {
        const t = createTestRoot({ frameloop: 'demand' });
        try {
            const { asset, paintMat, trimMat } = buildTwoSlotModelAsset(t.app);
            let bodyEntity: pc.Entity | null = null;
            const scriptMat = new PcStandardMaterial();
            scriptMat.name = 'ScriptHighlight';
            const overrideMat = new PcStandardMaterial();
            overrideMat.name = 'OverridePaint';

            function Scene({ showAll, showTrim }: { showAll: boolean; showTrim: boolean }) {
                return createElement(
                    Model,
                    { asset },
                    createElement(
                        Node,
                        {
                            path: 'Body',
                            ref: (el: pc.Entity | null) => {
                                bodyEntity = el;
                            }
                        },
                        showAll ? createElement(StandardMaterial, { slot: '*', diffuse: '#555555' }) : null,
                        showTrim ? createElement(StandardMaterial, { slot: 'name:Trim', diffuse: '#ff0000' }) : null
                    )
                );
            }

            await t.render(createElement(Scene, { showAll: true, showTrim: true }));
            const mis = bodyEntity!.render!.meshInstances;
            const allMat = mis[0].material;
            const trimOverrideMat = mis[1].material;
            // slot="name:Trim" matched authored 'Trim' even though slot="*" ran first!
            expect(allMat).not.toBe(paintMat);
            expect(trimOverrideMat).not.toBe(trimMat);
            expect(trimOverrideMat).not.toBe(allMat);

            // Unmount slot="name:Trim" first -> slot 1 falls back to live slot="*" material
            await t.render(createElement(Scene, { showAll: true, showTrim: false }));
            expect(mis[1].material).toBe(allMat);

            // Now unmount slot="*" -> restores authored paintMat and trimMat (never destroyed trimOverrideMat)
            await t.render(createElement(Scene, { showAll: false, showTrim: false }));
            expect(mis[0].material).toBe(paintMat);
            expect(mis[1].material).toBe(trimMat);

            // P1 #7: materialOverrides with fresh object literal on unrelated re-render does NOT clobber script swap
            function OverrideScene({ tick }: { tick: number }) {
                void tick;
                return createElement(
                    Model,
                    { asset },
                    createElement(Node, {
                        path: 'Body',
                        materialOverrides: { 'name:Paint': overrideMat },
                        ref: (el: pc.Entity | null) => {
                            bodyEntity = el;
                        }
                    })
                );
            }

            await t.render(createElement(OverrideScene, { tick: 0 }));
            const mis2 = bodyEntity!.render!.meshInstances;
            expect(mis2[0].material).toBe(overrideMat);

            // Imperative script swaps mi.material
            mis2[0].material = scriptMat;
            // Parent re-renders with new inline object having the same overrideMat
            await t.render(createElement(OverrideScene, { tick: 1 }));
            expect(mis2[0].material).toBe(scriptMat);

            scriptMat.destroy();
            overrideMat.destroy();
        } finally {
            await t.unmount();
        }
    });

    it('P1 #8: dynamically toggling remove={true|false} on adopted <Light> disables/restores without setting component.remove', async () => {
        const t = createTestRoot();
        try {
            const { asset } = buildTwoSlotModelAsset(t.app);
            let lampEntity: pc.Entity | null = null;
            const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

            const makeTree = (remove: boolean) =>
                createElement(
                    Model,
                    { asset },
                    createElement(
                        Node,
                        {
                            path: 'Lamp',
                            ref: (el: pc.Entity | null) => {
                                lampEntity = el;
                            }
                        },
                        createElement(Light, { remove, intensity: 4 })
                    )
                );

            await t.render(makeTree(false));
            expect(lampEntity!.light!.enabled).toBe(true);
            expect(lampEntity!.light!.intensity).toBe(4);
            expect('remove' in lampEntity!.light!).toBe(false);

            await t.render(makeTree(true));
            expect(lampEntity!.light!.enabled).toBe(false);
            expect('remove' in lampEntity!.light!).toBe(false);

            await t.render(makeTree(false));
            expect(lampEntity!.light!.enabled).toBe(true);
            expect(lampEntity!.light!.intensity).toBe(4);
            expect(warnSpy).not.toHaveBeenCalled();

            warnSpy.mockRestore();
        } finally {
            await t.unmount();
        }
    });

    it('P1 #9 & #10: PointerManager.setBackend swaps live and async pointerdown + window pointerup clears press state', async () => {
        const backendA = createMockPickerBackend();
        const backendB = createMockPickerBackend();
        const t = createTestRoot();
        const manager = new PointerManager(t.app, t.canvas as unknown as EventTarget, { backend: backendA });
        t.container.pointer = manager;

        try {
            let targetEntity: pc.Entity | null = null;
            const onDown = vi.fn();
            const onClick = vi.fn();

            await t.render(
                createElement(Entity, {
                    name: 'Clickable',
                    onPointerDown: onDown,
                    onClick,
                    ref: (el: pc.Entity | null) => {
                        targetEntity = el;
                    }
                })
            );

            // Swap backend live via setBackend
            backendA.setNextHit({ entity: targetEntity! });
            backendB.setNextHit({ entity: targetEntity! });
            manager.setBackend(backendB);

            await manager.handleDomEvent('pointerdown', { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
            await manager.handleDomEvent('pointerup', { pointerId: 1, button: 0, clientX: 10, clientY: 10 });

            expect(backendA.pickCount).toBe(0);
            expect(backendB.pickCount).toBeGreaterThan(0);
            expect(onDown).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledTimes(1);
        } finally {
            manager.dispose();
            await t.unmount();
        }
    });

    it('P1 #11: loadAmmo({ ammo: factory }) reuses singleton and invokes factory only once', async () => {
        const fakeAmmo = { _sentinel: 'factory-singleton' };
        const factory = vi.fn(() => Promise.resolve(fakeAmmo));

        const first = await loadAmmo({ ammo: factory });
        const second = await loadAmmo({ ammo: factory });

        expect(first).toBe(fakeAmmo);
        expect(second).toBe(fakeAmmo);
        expect(factory).toHaveBeenCalledTimes(1);
    });

    it('Phase 4 browser regression: <Model> composes transform with GLB root rotation and <Node name> matches single-root GLB', async () => {
        const t = createTestRoot();
        try {
            let glbRootRef: pc.Entity | null = null;
            const singleRootAsset = new Asset('terrain.glb', 'container', { url: 'terrain.glb' });
            singleRootAsset.resource = {
                instantiateRenderEntity() {
                    const terrain = new PcEntity('terrain', t.app);
                    terrain.setLocalEulerAngles(-90, 0, 0);
                    glbRootRef = terrain;
                    return terrain;
                }
            };
            singleRootAsset.loaded = true;

            let modelWrapper: pc.Entity | null = null;
            let matchedTerrain: pc.Entity | null = null;

            await t.render(
                createElement(
                    Model,
                    {
                        asset: singleRootAsset,
                        rotation: [0, -90, 0],
                        ref: (el: pc.Entity | null) => {
                            modelWrapper = el;
                        }
                    },
                    createElement(Node, {
                        name: 'terrain',
                        ref: (el: pc.Entity | null) => {
                            matchedTerrain = el;
                        }
                    })
                )
            );

            // Wrapper receives <Model rotation> while GLB root keeps its authored -90deg X rotation
            expect(modelWrapper).not.toBeNull();
            expect(modelWrapper).not.toBe(glbRootRef);
            expect(Math.round(glbRootRef!.getLocalEulerAngles().x)).toBe(-90);
            expect(Math.round(modelWrapper!.getLocalEulerAngles().y)).toBe(-90);
            // <Node name="terrain"> matches the GLB's own root node cleanly
            expect(matchedTerrain).toBe(glbRootRef);
        } finally {
            await t.unmount();
        }
    });

    it('Phase 4 browser regression: <Anim.Clip> sanitizes dotted clip names (e.g. t-rex.glb-animation-0) without throwing', async () => {
        const t = createTestRoot();
        try {
            const track = new AnimTrack('Walk', 1.0, [], [], []);
            let animEntity: pc.Entity | null = null;

            await t.render(
                createElement(
                    Entity,
                    {
                        ref: (el: pc.Entity | null) => {
                            animEntity = el;
                        }
                    },
                    createElement(
                        Anim,
                        { playing: true },
                        createElement(Anim.Clip, { name: 't-rex.glb-animation-0', track })
                    )
                )
            );

            expect(animEntity!.anim).toBeDefined();
            expect(animEntity!.anim!.baseLayer).not.toBeNull();
            expect(animEntity!.anim!.playable).toBe(true);
        } finally {
            await t.unmount();
        }
    });
});
