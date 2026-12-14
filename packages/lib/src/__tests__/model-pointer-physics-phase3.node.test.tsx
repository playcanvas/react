import {
    AppBase,
    Asset,
    Color,
    Entity as PcEntity,
    Mesh,
    MeshInstance,
    NullGraphicsDevice,
    StandardMaterial as PcStandardMaterial,
    Vec3
} from 'playcanvas';
import type { Material as PcMaterial } from 'playcanvas';
import { StrictMode, createElement, memo, useEffect } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PickHit, PickingBackend } from '../core.ts';
import {
    Collision,
    Entity,
    Joint,
    Light,
    Model,
    Node,
    Nodes,
    PlayCanvasPointerEvent,
    PointerManager,
    Render,
    RigidBody,
    StandardMaterial,
    buildAppOptions,
    configurePhysicsSystem,
    createMockPickerBackend,
    createPortal,
    createRoot,
    ensureAmmoLoaded,
    fullPreset,
    loadAmmo
} from '../core.ts';
import { act, createTestRoot } from '../testing.ts';

// ---------------------------------------------------------------------------
// Synthetic GLB ContainerResource Helper (100% real PlayCanvas instances)
// ---------------------------------------------------------------------------

interface SyntheticGlbRig {
    readonly asset: Asset;
    readonly paintMaterial: PcStandardMaterial;
    readonly chromeMaterial: PcStandardMaterial;
    readonly darkPaintMaterial: PcStandardMaterial;
    readonly defaultFallbackMaterial: PcStandardMaterial;
    readonly lastInstantiated: () => PcEntity | null;
    readonly dispose: () => void;
}

function createSyntheticGlbAsset(app: AppBase, rootName = 'Root'): SyntheticGlbRig {
    const paintMaterial = new PcStandardMaterial();
    paintMaterial.name = 'Paint';
    paintMaterial.diffuse = new Color(0.8, 0.1, 0.1);

    const chromeMaterial = new PcStandardMaterial();
    chromeMaterial.name = 'Chrome';
    chromeMaterial.diffuse = new Color(0.9, 0.9, 0.9);

    const darkPaintMaterial = new PcStandardMaterial();
    darkPaintMaterial.name = 'DarkPaint';
    darkPaintMaterial.diffuse = new Color(0.05, 0.05, 0.08);

    // Mirrors PlayCanvas 2.24 GlbContainerResource._defaultMaterial fallback quirk
    const defaultFallbackMaterial = new PcStandardMaterial();
    defaultFallbackMaterial.name = 'DefaultFallback';

    const mesh = new Mesh(app.graphicsDevice);
    let latestRoot: PcEntity | null = null;
    const variantTargets = new WeakMap<PcEntity, MeshInstance[]>();

    const containerResource = {
        _defaultMaterial: defaultFallbackMaterial,
        getMaterialVariants(): string[] {
            return ['Dark'];
        },
        instantiateRenderEntity(): PcEntity {
            const root = new PcEntity(rootName, app);

            const chassis = new PcEntity('Chassis', app);
            chassis.setLocalPosition(0, 1, 0);
            chassis.setLocalScale(1, 1, 1);
            chassis.tags.add('glb-authored');
            const chassisRender = chassis.addComponent('render', { castShadows: true });
            const paintMi = new MeshInstance(mesh, paintMaterial);
            const chromeMi = new MeshInstance(mesh, chromeMaterial);
            chassisRender.meshInstances = [paintMi, chromeMi];
            root.addChild(chassis);

            // Blender-style dotted child directly under Root for path="Root/Wheel.001"
            const wheel = new PcEntity('Wheel.001', app);
            wheel.setLocalPosition(2, 0, 0);
            const wheelRender = wheel.addComponent('render', { castShadows: true });
            wheelRender.meshInstances = [new MeshInstance(mesh, chromeMaterial)];
            root.addChild(wheel);

            // Duplicate-named bolts for index selection & ambiguity warning
            const bolt0 = new PcEntity('Bolt', app);
            bolt0.setLocalPosition(1, 0, 0);
            chassis.addChild(bolt0);

            const bolt1 = new PcEntity('Bolt', app);
            bolt1.setLocalPosition(-1, 0, 0);
            chassis.addChild(bolt1);

            // Parent/child GLB pair to verify React host chain bubbling for sibling <Node>s
            const door = new PcEntity('Door', app);
            const handle = new PcEntity('Handle', app);
            door.addChild(handle);
            chassis.addChild(door);

            // Authored lights for <Nodes match="**[light]">
            const headL = new PcEntity('HeadlightL', app);
            headL.addComponent('light', { type: 'point', intensity: 1.5 });
            chassis.addChild(headL);

            const headR = new PcEntity('HeadlightR', app);
            headR.addComponent('light', { type: 'spot', intensity: 2.0 });
            chassis.addChild(headR);

            variantTargets.set(root, [paintMi]);
            latestRoot = root;
            return root;
        },
        applyMaterialVariant(entity: PcEntity, variantName?: string): void {
            const instances = variantTargets.get(entity);
            if (!instances) {
                return;
            }
            if (variantName === 'Dark') {
                for (let i = 0; i < instances.length; i++) {
                    instances[i].material = darkPaintMaterial;
                }
            } else if (variantName === undefined || variantName === null) {
                // Reproduce PlayCanvas 2.24's quirk: resetting variant assigns `_defaultMaterial`
                // instead of restoring authored GLB material — <Model> must restore paintMaterial!
                for (let i = 0; i < instances.length; i++) {
                    instances[i].material = defaultFallbackMaterial;
                }
            }
        }
    };

    const asset = new Asset(`${rootName}.glb`, 'container');
    asset.resource = containerResource;
    asset.loaded = true;

    return {
        asset,
        paintMaterial,
        chromeMaterial,
        darkPaintMaterial,
        defaultFallbackMaterial,
        lastInstantiated: () => latestRoot,
        dispose() {
            paintMaterial.destroy();
            chromeMaterial.destroy();
            darkPaintMaterial.destroy();
            defaultFallbackMaterial.destroy();
        }
    };
}

// ---------------------------------------------------------------------------
// Headless Canvas + PointerManager Harness (zero jsdom, zero playcanvas mocks)
// ---------------------------------------------------------------------------

interface HeadlessCanvas extends EventTarget {
    width: number;
    height: number;
    clientWidth: number;
    clientHeight: number;
    readonly listenerCounts: () => Record<string, number>;
    readonly totalListeners: () => number;
    getBoundingClientRect: () => {
        left: number;
        top: number;
        width: number;
        height: number;
        right: number;
        bottom: number;
    };
    setPointerCapture: (pointerId: number) => void;
    releasePointerCapture: (pointerId: number) => void;
    dispatch: (event: { type: string; [key: string]: unknown }) => void;
}

function createHeadlessCanvas(width = 800, height = 600): HeadlessCanvas {
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const canvas: HeadlessCanvas = {
        width,
        height,
        clientWidth: width,
        clientHeight: height,
        listenerCounts() {
            const counts: Record<string, number> = {};
            for (const [k, set] of listeners) {
                if (set.size > 0) {
                    counts[k] = set.size;
                }
            }
            return counts;
        },
        totalListeners() {
            let total = 0;
            for (const set of listeners.values()) {
                total += set.size;
            }
            return total;
        },
        getBoundingClientRect() {
            return { left: 0, top: 0, width, height, right: width, bottom: height };
        },
        setPointerCapture() {
            // No-op in headless Node canvas
        },
        releasePointerCapture() {
            // No-op in headless Node canvas
        },
        addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
            if (!listener) {
                return;
            }
            let set = listeners.get(type);
            if (!set) {
                set = new Set();
                listeners.set(type, set);
            }
            set.add(listener);
        },
        removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
            if (!listener) {
                return;
            }
            listeners.get(type)?.delete(listener);
        },
        dispatchEvent(event: Event): boolean {
            this.dispatch(event as unknown as { type: string; [key: string]: unknown });
            return true;
        },
        dispatch(event: { type: string; [key: string]: unknown }) {
            const set = listeners.get(event.type);
            if (!set) {
                return;
            }
            for (const listener of Array.from(set)) {
                if (typeof listener === 'function') {
                    listener(event as unknown as Event);
                } else {
                    listener.handleEvent(event as unknown as Event);
                }
            }
        }
    };
    return canvas;
}

function createPointerHarness(options?: { strictMode?: boolean; backend?: PickingBackend; clickDistance?: number }) {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

    const canvas = createHeadlessCanvas(800, 600);
    const graphicsDevice = new NullGraphicsDevice(canvas as unknown as HTMLCanvasElement);
    const app = new AppBase(canvas as unknown as HTMLCanvasElement);
    app.init(buildAppOptions([fullPreset], { graphicsDevice }, canvas as unknown as Element));

    const manager = new PointerManager(app, canvas, {
        backend: options?.backend,
        clickDistance: options?.clickDistance
    });

    const root = createRoot(app, {
        frameloop: 'manual',
        pointer: manager,
        attachInputListeners: false
    });

    const strictMode = options?.strictMode ?? false;
    const render = async (element: ReactNode): Promise<void> => {
        const wrapped = strictMode ? createElement(StrictMode, null, element) : element;
        await act(async () => {
            root.render(wrapped);
        });
    };

    let disposed = false;
    const unmount = async (): Promise<void> => {
        if (disposed) {
            return;
        }
        disposed = true;
        await act(async () => {
            root.unmount();
        });
        app.destroy();
    };

    return { app, canvas, manager, root, render, unmount };
}

afterEach(() => {
    vi.restoreAllMocks();
});

// ===========================================================================
// 1. <Model>, <Node>, <Nodes>, and createPortal
// ===========================================================================

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Phase 3 <Model>, <Node>, <Nodes> & createPortal ($label)', ({ label, strictMode }) => {
    it('instantiates GLB hierarchy in 1 commit, resolves dotted "/" paths, selects by index, and warns on ambiguous names', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `Root_${label}`);
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        let readyEntity: PcEntity | null = null;
        let readyAsset: Asset | null = null;
        const modelRef = { current: null as PcEntity | null };
        const wheelRef = { current: null as PcEntity | null };
        const bolt1Ref = { current: null as PcEntity | null };
        const ambiguousBoltRef = { current: null as PcEntity | null };

        await t.render(
            createElement(
                Model,
                {
                    asset: glb.asset,
                    ref: modelRef,
                    onReady: (entity, asset) => {
                        readyEntity = entity;
                        readyAsset = asset;
                    }
                },
                createElement(Node, { path: `Root_${label}/Wheel.001`, ref: wheelRef }),
                createElement(Node, { name: 'Bolt', index: 1, ref: bolt1Ref }),
                createElement(Node, { name: 'Bolt', ref: ambiguousBoltRef })
            )
        );

        expect(modelRef.current).toBeInstanceOf(PcEntity);
        expect(readyEntity).toBe(modelRef.current);
        expect(readyAsset).toBe(glb.asset);

        // "/" path lookup succeeds with dot in node name ("Wheel.001")
        expect(wheelRef.current).not.toBeNull();
        expect(wheelRef.current!.name).toBe('Wheel.001');
        expect(wheelRef.current!.getLocalPosition().x).toBeCloseTo(2);

        // index={1} selects second Bolt (x = -1), ambiguous name defaults to index 0 (x = 1) and logs dev warning
        expect(bolt1Ref.current).not.toBeNull();
        expect(bolt1Ref.current!.getLocalPosition().x).toBeCloseTo(-1);

        expect(ambiguousBoltRef.current).not.toBeNull();
        expect(ambiguousBoltRef.current!.getLocalPosition().x).toBeCloseTo(1);
        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(String(warnSpy.mock.calls[0]?.[0])).toContain('<Node name="Bolt">');
        expect(String(warnSpy.mock.calls[0]?.[0])).toContain('Chassis/Bolt');

        // Unmounting <Model> destroys instantiated entity without unloading shared container asset
        const instantiated = modelRef.current!;
        await t.render(null);
        expect(instantiated.parent).toBeNull();
        expect(t.container.destroyedEntities.has(instantiated)).toBe(true);
        expect(glb.asset.loaded).toBe(true);
        expect(glb.asset.resource).toBeDefined();

        glb.dispose();
        await t.unmount();
    });

    it('<Node> adopts preexisting GLB transforms/components in 1 commit and restores authored baselines on prop removal and unmount', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `AdoptRoot_${label}`);

        const chassisRef = { current: null as PcEntity | null };

        function Scene({ mountNode, overrideProps }: { mountNode: boolean; overrideProps: boolean }) {
            return createElement(
                Model,
                { asset: glb.asset },
                mountNode
                    ? createElement(
                          Node,
                          {
                              path: 'Chassis',
                              ref: chassisRef,
                              position: overrideProps ? [5, 6, 7] : undefined,
                              scale: overrideProps ? [2, 3, 4] : undefined,
                              enabled: overrideProps ? false : undefined,
                              tags: overrideProps ? ['react-selected'] : undefined
                          },
                          createElement(Render, { castShadows: overrideProps ? false : undefined }),
                          createElement(Light, { type: 'point', intensity: 4 })
                      )
                    : null
            );
        }

        // Mount with overrides: applied synchronously in 1 commit
        await t.render(createElement(Scene, { mountNode: true, overrideProps: true }));
        const chassis = chassisRef.current!;
        expect(chassis).not.toBeNull();
        expect(chassis.getLocalPosition().x).toBeCloseTo(5);
        expect(chassis.getLocalPosition().y).toBeCloseTo(6);
        expect(chassis.getLocalPosition().z).toBeCloseTo(7);
        expect(chassis.getLocalScale().x).toBeCloseTo(2);
        expect(chassis.enabled).toBe(false);
        expect(chassis.tags.has('react-selected')).toBe(true);
        expect(chassis.render?.castShadows).toBe(false);
        expect(chassis.light?.intensity).toBeCloseTo(4);

        // Removing props restores exact authored GLB baselines
        await t.render(createElement(Scene, { mountNode: true, overrideProps: false }));
        expect(chassis.getLocalPosition().x).toBeCloseTo(0);
        expect(chassis.getLocalPosition().y).toBeCloseTo(1);
        expect(chassis.getLocalPosition().z).toBeCloseTo(0);
        expect(chassis.getLocalScale().x).toBeCloseTo(1);
        expect(chassis.getLocalScale().y).toBeCloseTo(1);
        expect(chassis.getLocalScale().z).toBeCloseTo(1);
        expect(chassis.enabled).toBe(true);
        expect(chassis.tags.has('glb-authored')).toBe(true);
        expect(chassis.tags.has('react-selected')).toBe(false);
        expect(chassis.render?.castShadows).toBe(true);

        // Re-apply overrides then unmount <Node>: GLB entity & adopted Render survive with baselines restored; owned Light removed
        await t.render(createElement(Scene, { mountNode: true, overrideProps: true }));
        expect(chassis.render?.castShadows).toBe(false);

        await t.render(createElement(Scene, { mountNode: false, overrideProps: true }));
        expect((chassis as unknown as { _destroyed?: boolean })._destroyed).not.toBe(true);
        expect(chassis.getLocalPosition().y).toBeCloseTo(1);
        expect(chassis.enabled).toBe(true);
        expect(chassis.render).toBeDefined();
        expect(chassis.render?.castShadows).toBe(true);
        expect(chassis.light).toBeUndefined();

        glb.dispose();
        await t.unmount();
    });

    it('snapshots and restores meshInstance materials for materialOverrides and <StandardMaterial slot=...>', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `MatRoot_${label}`);

        const overridePaint = new PcStandardMaterial();
        overridePaint.name = 'CustomPaint';
        const overrideIndex1 = new PcStandardMaterial();
        overrideIndex1.name = 'CustomIndex1';

        const chassisRef = { current: null as PcEntity | null };

        // 1. Imperative `materialOverrides` on <Node>
        function OverridesScene({ overrides }: { overrides?: Record<string, PcMaterial | null | undefined> }) {
            return createElement(
                Model,
                { asset: glb.asset },
                createElement(Node, { path: 'Chassis', ref: chassisRef, materialOverrides: overrides })
            );
        }

        await t.render(
            createElement(OverridesScene, {
                overrides: { 'name:Paint': overridePaint, 'index:1': overrideIndex1 }
            })
        );

        const chassis = chassisRef.current!;
        const [mi0, mi1] = chassis.render!.meshInstances;
        expect(mi0.material).toBe(overridePaint);
        expect(mi1.material).toBe(overrideIndex1);

        // Removing 'name:Paint' restores slot 0 while keeping slot 1 overridden
        await t.render(
            createElement(OverridesScene, {
                overrides: { 'name:Paint': null, 'index:1': overrideIndex1 }
            })
        );
        expect(mi0.material).toBe(glb.paintMaterial);
        expect(mi1.material).toBe(overrideIndex1);

        // Clearing overrides restores all slots
        await t.render(createElement(OverridesScene, { overrides: undefined }));
        expect(mi0.material).toBe(glb.paintMaterial);
        expect(mi1.material).toBe(glb.chromeMaterial);

        // 2. Declarative <StandardMaterial slot="name:Paint" />, slot="index:0", slot="*"
        const slotMatRef = { current: null as PcStandardMaterial | null };

        function DeclarativeSlotScene({ slot }: { slot: string | null }) {
            return createElement(
                Model,
                { asset: glb.asset },
                createElement(
                    Node,
                    { path: 'Chassis', ref: chassisRef },
                    slot !== null
                        ? createElement(StandardMaterial, { key: slot, slot, diffuse: '#00ff00', ref: slotMatRef })
                        : null
                )
            );
        }

        // slot="name:Paint"
        await t.render(createElement(DeclarativeSlotScene, { slot: 'name:Paint' }));
        const [slotMi0, slotMi1] = chassisRef.current!.render!.meshInstances;
        expect(slotMi0.material).toBe(slotMatRef.current);
        expect(slotMi1.material).toBe(glb.chromeMaterial);

        // slot="index:0"
        await t.render(createElement(DeclarativeSlotScene, { slot: 'index:0' }));
        expect(slotMi0.material).toBe(slotMatRef.current);
        expect(slotMi1.material).toBe(glb.chromeMaterial);

        // slot="*"
        await t.render(createElement(DeclarativeSlotScene, { slot: '*' }));
        expect(slotMi0.material).toBe(slotMatRef.current);
        expect(slotMi1.material).toBe(slotMatRef.current);

        // Unmounting declarative slot material restores exact authored GLB materials
        await t.render(createElement(DeclarativeSlotScene, { slot: null }));
        expect(slotMi0.material).toBe(glb.paintMaterial);
        expect(slotMi1.material).toBe(glb.chromeMaterial);

        overridePaint.destroy();
        overrideIndex1.destroy();
        glb.dispose();
        await t.unmount();
    });

    it('adopted <Render remove /> disables preexisting GLB component and restores it on unmount', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `RemoveRoot_${label}`);
        const chassisRef = { current: null as PcEntity | null };

        function Scene({ hideRender }: { hideRender: boolean }) {
            return createElement(
                Model,
                { asset: glb.asset },
                createElement(
                    Node,
                    { path: 'Chassis', ref: chassisRef },
                    hideRender ? createElement(Render, { remove: true }) : null
                )
            );
        }

        await t.render(createElement(Scene, { hideRender: true }));
        const chassis = chassisRef.current!;
        expect(chassis.render).toBeDefined();
        expect(chassis.render!.enabled).toBe(false);

        await t.render(createElement(Scene, { hideRender: false }));
        expect(chassis.render).toBeDefined();
        expect(chassis.render!.enabled).toBe(true);

        glb.dispose();
        await t.unmount();
    });

    it('<Model variant="Dark" /> applies variant and restores authored GLB materials when cleared to null/undefined', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `VariantRoot_${label}`);
        const modelRef = { current: null as PcEntity | null };

        function Scene({ variant }: { variant?: string | null }) {
            return createElement(Model, { asset: glb.asset, variant, ref: modelRef });
        }

        await t.render(createElement(Scene, { variant: 'Dark' }));
        const chassis = modelRef.current!.findByName('Chassis') as PcEntity;
        const paintMi = chassis.render!.meshInstances[0];
        expect(paintMi.material).toBe(glb.darkPaintMaterial);

        // Clearing variant to null must bypass PlayCanvas 2.24's _defaultMaterial quirk and restore paintMaterial
        await t.render(createElement(Scene, { variant: null }));
        expect(paintMi.material).toBe(glb.paintMaterial);

        // Re-apply and clear to undefined
        await t.render(createElement(Scene, { variant: 'Dark' }));
        expect(paintMi.material).toBe(glb.darkPaintMaterial);
        await t.render(createElement(Scene, { variant: undefined }));
        expect(paintMi.material).toBe(glb.paintMaterial);

        glb.dispose();
        await t.unmount();
    });

    it('<Nodes match="**[light]"> portals onto matching descendants without extra sibling re-renders and cleans up on unmount', async () => {
        const t = createTestRoot({ strictMode });
        const glb = createSyntheticGlbAsset(t.app, `NodesRoot_${label}`);

        const modelRef = { current: null as PcEntity | null };
        let siblingCommits = 0;

        const SiblingTracker = memo(function SiblingTracker() {
            useEffect(() => {
                siblingCommits++;
            });
            return null;
        });

        function Scene({ patchLights }: { patchLights: boolean }) {
            return createElement(
                Model,
                { asset: glb.asset, ref: modelRef },
                createElement(SiblingTracker),
                patchLights
                    ? createElement(Nodes, { match: '**[light]' }, (_entity: PcEntity, path: string) =>
                          createElement(Entity, { name: `marker:${path}` })
                      )
                    : null
            );
        }

        // First mount <Model> without <Nodes> to establish baseline sibling commit count
        await t.render(createElement(Scene, { patchLights: false }));
        const baselineCommits = siblingCommits;
        expect(baselineCommits).toBeGreaterThanOrEqual(1);

        // Mounting <Nodes match="**[light]"> portals onto matching descendants with ZERO extra sibling renders
        await t.render(createElement(Scene, { patchLights: true }));
        expect(siblingCommits).toBe(baselineCommits);

        const root = modelRef.current!;
        const headL = root.findByName('HeadlightL') as PcEntity;
        const headR = root.findByName('HeadlightR') as PcEntity;
        const chassis = root.findByName('Chassis') as PcEntity;

        expect(headL.findByName('marker:Chassis/HeadlightL')).not.toBeNull();
        expect(headR.findByName('marker:Chassis/HeadlightR')).not.toBeNull();
        // Non-light nodes must NOT be matched
        expect(chassis.children.some((c) => c.name.startsWith('marker:'))).toBe(false);

        // Unmounting <Nodes> removes only portaled React children and leaves GLB lights intact
        await t.render(createElement(Scene, { patchLights: false }));
        expect(siblingCommits).toBe(baselineCommits);
        expect(headL.findByName('marker:Chassis/HeadlightL')).toBeNull();
        expect(headR.findByName('marker:Chassis/HeadlightR')).toBeNull();
        expect(headL.light?.intensity).toBeCloseTo(1.5);
        expect(headR.light?.intensity).toBeCloseTo(2.0);

        glb.dispose();
        await t.unmount();
    });

    it('createPortal(jsx, entity) mounts/unmounts only React-owned additions and leaves target entity intact', async () => {
        const t = createTestRoot({ strictMode });

        const targetEntity = new PcEntity('ExternalTarget', t.app);
        const preexistingChild = new PcEntity('PreexistingChild', t.app);
        targetEntity.addChild(preexistingChild);
        t.app.root.addChild(targetEntity);

        function PortalScene({ mounted }: { mounted: boolean }) {
            if (!mounted) {
                return null;
            }
            return createPortal(
                createElement(Entity, { name: 'PortalBadge' }, createElement(Light, { type: 'point', intensity: 3 })),
                targetEntity
            );
        }

        await t.render(createElement(PortalScene, { mounted: true }));
        const badge = targetEntity.findByName('PortalBadge') as PcEntity | null;
        expect(badge).not.toBeNull();
        expect(badge!.parent).toBe(targetEntity);
        expect(badge!.light?.intensity).toBeCloseTo(3);

        await t.render(createElement(PortalScene, { mounted: false }));
        expect(targetEntity.findByName('PortalBadge')).toBeNull();
        expect((targetEntity as unknown as { _destroyed?: boolean })._destroyed).not.toBe(true);
        expect(targetEntity.parent).toBe(t.app.root);
        expect(targetEntity.findByName('PreexistingChild')).toBe(preexistingChild);

        await t.unmount();
    });
});

// ===========================================================================
// 2. PointerManager
// ===========================================================================

describe('Phase 3 PointerManager', () => {
    it('allocates zero Picker and attaches zero DOM listeners when no pointer handlers exist', async () => {
        const h = createPointerHarness();
        const addListenerSpy = vi.spyOn(h.canvas, 'addEventListener');

        await h.render(createElement(Entity, { name: 'idle-box' }));

        expect(h.manager.hasActiveDemand).toBe(false);
        expect(h.manager.hasBackend).toBe(false);
        expect(h.manager.hasDomListeners).toBe(false);
        expect(h.canvas.totalListeners()).toBe(0);
        expect(addListenerSpy).not.toHaveBeenCalled();

        // Adding and removing a handler cleans listeners back to 0
        await h.render(createElement(Entity, { name: 'idle-box', onClick: () => undefined }));
        expect(h.manager.hasActiveDemand).toBe(true);
        expect(h.manager.hasDomListeners).toBe(true);
        expect(h.canvas.totalListeners()).toBeGreaterThan(0);

        await h.render(createElement(Entity, { name: 'idle-box' }));
        expect(h.manager.hasActiveDemand).toBe(false);
        expect(h.manager.hasDomListeners).toBe(false);
        expect(h.canvas.totalListeners()).toBe(0);

        await h.unmount();
    });

    it('performs zero picking on pointermove when hoverCount === 0 and picks only on pointerdown/pointerup', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend });

        const clicks: string[] = [];
        const targetRef = { current: null as PcEntity | null };

        await h.render(
            createElement(Entity, {
                name: 'click-only',
                ref: targetRef,
                onClick: (e) => {
                    clicks.push(e.target.name);
                }
            })
        );

        expect(h.manager.hoverCount).toBe(0);
        expect(h.manager.pressCount).toBe(1);
        expect(h.canvas.listenerCounts().pointermove).toBeUndefined();

        backend.setNextHit({ entity: targetRef.current! });

        // Both canvas DOM dispatch and direct handleDomEvent do zero picking for pointermove
        h.canvas.dispatch({ type: 'pointermove', clientX: 50, clientY: 50, pointerId: 1 });
        await h.manager.handleDomEvent('pointermove', { clientX: 50, clientY: 50, pointerId: 1 });
        expect(backend.pickCount).toBe(0);

        // Press events DO pick
        await h.manager.handleDomEvent('pointerdown', { clientX: 50, clientY: 50, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 50, clientY: 50, pointerId: 1, button: 0 });
        expect(backend.pickCount).toBe(2);
        expect(clicks).toEqual(['click-only']);

        await h.unmount();
    });

    it('dispatches exact W3C hover diff (out, leave, over, enter) along the React host chain, including sibling <Node>s nested in a GLB', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend });

        // Part A: Nested React tree (Root -> BranchA -> LeafA, Root -> BranchB -> LeafB)
        const log: string[] = [];
        const refs = {
            root: { current: null as PcEntity | null },
            branchA: { current: null as PcEntity | null },
            leafA: { current: null as PcEntity | null },
            branchB: { current: null as PcEntity | null },
            leafB: { current: null as PcEntity | null }
        };

        const makeHandlers = (label: string) => ({
            onPointerOut: (e: PlayCanvasPointerEvent) => log.push(`out:${label}(t=${e.target.name})`),
            onPointerLeave: (e: PlayCanvasPointerEvent) => log.push(`leave:${label}(t=${e.target.name})`),
            onPointerOver: (e: PlayCanvasPointerEvent) => log.push(`over:${label}(t=${e.target.name})`),
            onPointerEnter: (e: PlayCanvasPointerEvent) => log.push(`enter:${label}(t=${e.target.name})`)
        });

        await h.render(
            createElement(
                Entity,
                { name: 'Root', ref: refs.root, ...makeHandlers('Root') },
                createElement(
                    Entity,
                    { name: 'BranchA', ref: refs.branchA, ...makeHandlers('BranchA') },
                    createElement(Entity, { name: 'LeafA', ref: refs.leafA, ...makeHandlers('LeafA') })
                ),
                createElement(
                    Entity,
                    { name: 'BranchB', ref: refs.branchB, ...makeHandlers('BranchB') },
                    createElement(Entity, { name: 'LeafB', ref: refs.leafB, ...makeHandlers('LeafB') })
                )
            )
        );

        // Move onto LeafA
        backend.setNextHit({ entity: refs.leafA.current! });
        await h.manager.handleDomEvent('pointermove', { clientX: 10, clientY: 10, pointerId: 1 });
        expect(log).toEqual([
            'over:LeafA(t=LeafA)',
            'over:BranchA(t=LeafA)',
            'over:Root(t=LeafA)',
            'enter:Root(t=Root)',
            'enter:BranchA(t=BranchA)',
            'enter:LeafA(t=LeafA)'
        ]);

        // Move from LeafA -> LeafB (NCA = Root):
        // 1. pointerout bubbles LeafA -> BranchA -> Root
        // 2. pointerleave non-bubbling inner->outer strictly below Root: LeafA, BranchA (NOT Root)
        // 3. pointerover bubbles LeafB -> BranchB -> Root
        // 4. pointerenter non-bubbling outer->inner strictly below Root: BranchB, LeafB (NOT Root)
        log.length = 0;
        backend.setNextHit({ entity: refs.leafB.current! });
        await h.manager.handleDomEvent('pointermove', { clientX: 20, clientY: 20, pointerId: 1 });
        expect(log).toEqual([
            'out:LeafA(t=LeafA)',
            'out:BranchA(t=LeafA)',
            'out:Root(t=LeafA)',
            'leave:LeafA(t=LeafA)',
            'leave:BranchA(t=BranchA)',
            'over:LeafB(t=LeafB)',
            'over:BranchB(t=LeafB)',
            'over:Root(t=LeafB)',
            'enter:BranchB(t=BranchB)',
            'enter:LeafB(t=LeafB)'
        ]);

        // Part B: Sibling <Node>s that are parent/child in the GLB (Handle.parent === Door)
        const glb = createSyntheticGlbAsset(h.app, 'CarModel');
        const glbLog: string[] = [];
        const doorRef = { current: null as PcEntity | null };
        const handleRef = { current: null as PcEntity | null };

        const makeGlbHandlers = (label: string) => ({
            onPointerOut: () => glbLog.push(`out:${label}`),
            onPointerLeave: () => glbLog.push(`leave:${label}`),
            onPointerOver: () => glbLog.push(`over:${label}`),
            onPointerEnter: () => glbLog.push(`enter:${label}`),
            onClick: () => glbLog.push(`click:${label}`)
        });

        await h.render(
            createElement(
                Model,
                { asset: glb.asset, ...makeGlbHandlers('Model') },
                createElement(Node, { path: 'Chassis/Door', ref: doorRef, ...makeGlbHandlers('Door') }),
                createElement(Node, { path: 'Chassis/Door/Handle', ref: handleRef, ...makeGlbHandlers('Handle') })
            )
        );

        // Sanity check: Handle is genuinely a PlayCanvas child of Door in the GLB!
        expect(handleRef.current!.parent).toBe(doorRef.current);

        // Hover Door, then move to Handle — because they are sibling <Node>s in React,
        // Door MUST receive out+leave and Handle MUST receive over+enter (NCA = Model)!
        backend.setNextHit({ entity: doorRef.current! });
        await h.manager.handleDomEvent('pointermove', { clientX: 30, clientY: 30, pointerId: 2 });
        glbLog.length = 0;

        backend.setNextHit({ entity: handleRef.current! });
        await h.manager.handleDomEvent('pointermove', { clientX: 35, clientY: 35, pointerId: 2 });
        expect(glbLog).toEqual(['out:Door', 'out:Model', 'leave:Door', 'over:Handle', 'over:Model', 'enter:Handle']);

        // Clicking Handle bubbles to Model, NEVER to sibling Door
        glbLog.length = 0;
        await h.manager.handleDomEvent('pointerdown', { clientX: 35, clientY: 35, pointerId: 2, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 35, clientY: 35, pointerId: 2, button: 0 });
        expect(glbLog).toEqual(['click:Handle', 'click:Model']);

        glb.dispose();
        await h.unmount();
    });

    it('supports stopPropagation() and stopImmediatePropagation() on PlayCanvasPointerEvent', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend });

        const childRef = { current: null as PcEntity | null };
        const events: string[] = [];
        let mode: 'none' | 'stop' | 'immediate' = 'none';
        let lastEvent: PlayCanvasPointerEvent | null = null;

        await h.render(
            createElement(
                Entity,
                {
                    name: 'Parent',
                    onPointerDown: () => {
                        events.push('parent');
                    }
                },
                createElement(Entity, {
                    name: 'Child',
                    ref: childRef,
                    onPointerDown: (e) => {
                        lastEvent = e as PlayCanvasPointerEvent;
                        events.push('child');
                        if (mode === 'stop') {
                            e.stopPropagation();
                        } else if (mode === 'immediate') {
                            e.stopImmediatePropagation();
                        }
                    }
                })
            )
        );

        backend.setNextHit({ entity: childRef.current! });

        // Normal bubbling
        mode = 'none';
        await h.manager.handleDomEvent('pointerdown', {
            clientX: 12,
            clientY: 34,
            pointerId: 1,
            button: 0,
            shiftKey: true
        });
        expect(events).toEqual(['child', 'parent']);
        expect(lastEvent).toBeInstanceOf(PlayCanvasPointerEvent);
        expect(lastEvent!.clientX).toBe(12);
        expect(lastEvent!.clientY).toBe(34);
        expect(lastEvent!.shiftKey).toBe(true);
        expect(lastEvent!.isPropagationStopped).toBe(false);

        // stopPropagation()
        events.length = 0;
        mode = 'stop';
        await h.manager.handleDomEvent('pointerdown', { clientX: 12, clientY: 34, pointerId: 1, button: 0 });
        expect(events).toEqual(['child']);
        expect(lastEvent!.isPropagationStopped).toBe(true);
        expect(lastEvent!.isImmediatePropagationStopped).toBe(false);

        // stopImmediatePropagation()
        events.length = 0;
        mode = 'immediate';
        await h.manager.handleDomEvent('pointerdown', { clientX: 12, clientY: 34, pointerId: 1, button: 0 });
        expect(events).toEqual(['child']);
        expect(lastEvent!.isPropagationStopped).toBe(true);
        expect(lastEvent!.isImmediatePropagationStopped).toBe(true);

        await h.unmount();
    });

    it('routes captured pointermove directly to capturing host without picking and resumes after releasePointerCapture', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend });

        const aRef = { current: null as PcEntity | null };
        const bRef = { current: null as PcEntity | null };
        const moves: string[] = [];
        let releaseNextMove = false;

        await h.render(
            createElement(
                Entity,
                { name: 'Stage' },
                createElement(Entity, {
                    name: 'KnobA',
                    ref: aRef,
                    onPointerDown: (e) => {
                        e.setPointerCapture();
                    },
                    onPointerMove: (e) => {
                        moves.push(`A:${e.clientX}`);
                        if (releaseNextMove) {
                            e.releasePointerCapture();
                        }
                    }
                }),
                createElement(Entity, {
                    name: 'KnobB',
                    ref: bRef,
                    onPointerMove: (e) => {
                        moves.push(`B:${e.clientX}`);
                    }
                })
            )
        );

        // Pointer down on KnobA captures pointerId 7
        backend.setNextHit({ entity: aRef.current! });
        await h.manager.handleDomEvent('pointerdown', { clientX: 10, clientY: 10, pointerId: 7, button: 0 });

        // Reset pick counter and aim mock backend at KnobB; captured move must route to KnobA with 0 picks!
        backend.resetPickCount();
        backend.setNextHit({ entity: bRef.current! });

        await h.manager.handleDomEvent('pointermove', { clientX: 100, clientY: 10, pointerId: 7 });
        expect(backend.pickCount).toBe(0);
        expect(moves).toEqual(['A:100']);

        // Release capture on the next move
        releaseNextMove = true;
        await h.manager.handleDomEvent('pointermove', { clientX: 150, clientY: 10, pointerId: 7 });
        expect(backend.pickCount).toBe(0);
        expect(moves).toEqual(['A:100', 'A:150']);

        // Subsequent move resumes picking and delivers to KnobB
        await h.manager.handleDomEvent('pointermove', { clientX: 200, clientY: 10, pointerId: 7 });
        expect(backend.pickCount).toBe(1);
        expect(moves).toEqual(['A:100', 'A:150', 'B:200']);

        await h.unmount();
    });

    it('enforces drag-tolerant click (distance, pointerId, button) and bubbles from NCA on split down/up children', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend, clickDistance: 6 });

        const parentRef = { current: null as PcEntity | null };
        const childARef = { current: null as PcEntity | null };
        const childBRef = { current: null as PcEntity | null };
        const clicks: string[] = [];

        await h.render(
            createElement(
                Entity,
                {
                    name: 'Panel',
                    ref: parentRef,
                    onClick: (e) => clicks.push(`Panel(t=${e.target.name})`)
                },
                createElement(Entity, {
                    name: 'BtnA',
                    ref: childARef,
                    onClick: (e) => clicks.push(`BtnA(t=${e.target.name})`)
                }),
                createElement(Entity, {
                    name: 'BtnB',
                    ref: childBRef,
                    onClick: (e) => clicks.push(`BtnB(t=${e.target.name})`)
                })
            )
        );

        // 1. Within clickDistance (hypot(3, 4) = 5 <= 6), matching pointerId & button -> fires click
        backend.setNextHit({ entity: childARef.current! });
        await h.manager.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 103, clientY: 104, pointerId: 1, button: 0 });
        expect(clicks).toEqual(['BtnA(t=BtnA)', 'Panel(t=BtnA)']);

        // 2. Dragged beyond clickDistance (dist = 20 > 6) -> suppresses click
        clicks.length = 0;
        await h.manager.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 120, clientY: 100, pointerId: 1, button: 0 });
        expect(clicks).toEqual([]);

        // 3. Mismatched button -> suppresses click
        await h.manager.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 100, clientY: 100, pointerId: 1, button: 2 });
        expect(clicks).toEqual([]);

        // 4. Mismatched pointerId -> suppresses click
        await h.manager.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 100, clientY: 100, pointerId: 2, button: 0 });
        expect(clicks).toEqual([]);

        // 5. Down on BtnA, up on BtnB (within clickDistance) -> bubbles click from NCA (Panel) only!
        backend.setNextHit({ entity: childARef.current! });
        await h.manager.handleDomEvent('pointerdown', { clientX: 100, clientY: 100, pointerId: 3, button: 0 });
        backend.setNextHit({ entity: childBRef.current! });
        await h.manager.handleDomEvent('pointerup', { clientX: 102, clientY: 100, pointerId: 3, button: 0 });
        expect(clicks).toEqual(['Panel(t=Panel)']);

        await h.unmount();
    });

    it('suppresses 3D picking when ElementInput has a hovered 2D element', async () => {
        const backend = createMockPickerBackend();
        const h = createPointerHarness({ backend });

        const boxRef = { current: null as PcEntity | null };
        const hits: string[] = [];

        await h.render(
            createElement(Entity, {
                name: 'Box3D',
                ref: boxRef,
                onPointerEnter: () => hits.push('enter'),
                onClick: () => hits.push('click')
            })
        );

        backend.setNextHit({ entity: boxRef.current! });

        // Simulate PlayCanvas ElementInput hovering a 2D UI button
        const elementInputStub = {
            enabled: true,
            _hoveredElement: { id: 'ui-button' } as { id: string } | null,
            detach: () => undefined
        };
        (h.app as unknown as { elementInput: unknown }).elementInput = elementInputStub;

        await h.manager.handleDomEvent('pointermove', { clientX: 40, clientY: 40, pointerId: 1 });
        await h.manager.handleDomEvent('pointerdown', { clientX: 40, clientY: 40, pointerId: 1, button: 0 });
        await h.manager.handleDomEvent('pointerup', { clientX: 40, clientY: 40, pointerId: 1, button: 0 });
        expect(backend.pickCount).toBe(0);
        expect(hits).toEqual([]);

        // Clearing _hoveredElement restores 3D picking
        elementInputStub._hoveredElement = null;
        await h.manager.handleDomEvent('pointermove', { clientX: 40, clientY: 40, pointerId: 1 });
        expect(backend.pickCount).toBe(1);
        expect(hits).toEqual(['enter']);

        await h.unmount();
    });

    it.each(['pointerleave', 'pointercancel'] as const)(
        'releases hover state on %s even if a new pointer reuses the ID during a pick',
        async (end) => {
            let finish!: (hit: PickHit) => void;
            const pending = new Promise<PickHit>((resolve) => {
                finish = resolve;
            });
            const backend = createMockPickerBackend(() => pending);
            const h = createPointerHarness({ backend });
            const moves: (number | undefined)[] = [];
            const event = { pointerId: 17, pointerType: 'touch', clientX: 10, clientY: 20 };

            try {
                await h.render(<Entity onPointerMove={(e) => moves.push(e.clientX)} />);
                const hit = { entity: h.app.root.children[0] as PcEntity };
                const stale = h.manager.handleDomEvent('pointermove', event);
                const leave = h.manager.handleDomEvent(end, event);
                backend.setNextHit(hit);
                const fresh = h.manager.handleDomEvent('pointermove', { ...event, clientX: 30 });
                finish(hit);
                await Promise.all([stale, leave, fresh]);

                expect(moves).toEqual([30]);
                await h.manager.handleDomEvent(end, event);
                expect(h.manager['_hoverEpochs'].size).toBe(0);
            } finally {
                await h.unmount();
            }
        }
    );

    it('discards stale slow async hover picks superseded by newer pointermoves and coalesces queued hovers', async () => {
        interface DeferredPick {
            readonly x: number;
            readonly promise: Promise<PickHit | null>;
            readonly resolve: (hit: PickHit | null) => void;
        }

        const pendingPicks: DeferredPick[] = [];
        const backend = createMockPickerBackend((x) => {
            let resolveFn!: (hit: PickHit | null) => void;
            const promise = new Promise<PickHit | null>((resolve) => {
                resolveFn = resolve;
            });
            pendingPicks.push({ x, promise, resolve: resolveFn });
            return promise;
        });

        const h = createPointerHarness({ backend });
        const aRef = { current: null as PcEntity | null };
        const cRef = { current: null as PcEntity | null };
        const entered: string[] = [];

        await h.render(
            createElement(
                Entity,
                { name: 'Root' },
                createElement(Entity, { name: 'EntityA', ref: aRef, onPointerEnter: () => entered.push('EntityA') }),
                createElement(Entity, { name: 'EntityC', ref: cRef, onPointerEnter: () => entered.push('EntityC') })
            )
        );

        // Fire 3 rapid pointermoves while pick #1 is still in-flight:
        // #1 starts picking immediately; #2 is queued; #3 coalesces #2 in the queue!
        const p1 = h.manager.handleDomEvent('pointermove', { clientX: 10, clientY: 10, pointerId: 1 });
        const p2 = h.manager.handleDomEvent('pointermove', { clientX: 20, clientY: 20, pointerId: 1 });
        const p3 = h.manager.handleDomEvent('pointermove', { clientX: 30, clientY: 30, pointerId: 1 });

        expect(pendingPicks).toHaveLength(1);
        expect(pendingPicks[0].x).toBe(10);

        // Stale pick #1 resolves with EntityA — MUST be discarded because hoverEpoch advanced!
        pendingPicks[0].resolve({ entity: aRef.current! });
        await p1;
        await p2;

        expect(entered).toEqual([]);
        // Queue drained directly to #3 (x=30), skipping coalesced #2 (x=20)
        expect(pendingPicks).toHaveLength(2);
        expect(pendingPicks[1].x).toBe(30);

        pendingPicks[1].resolve({ entity: cRef.current! });
        await p3;

        expect(entered).toEqual(['EntityC']);
        expect(backend.pickCount).toBe(2);

        await h.unmount();
    });
});

// ===========================================================================
// 3. PhysicsTransaction & Real Ammo (sync-ammo)
// ===========================================================================

describe('Phase 3 PhysicsTransaction & Real sync-ammo', () => {
    it('applies the latest queued props, restores removals and rebuilds only changed shapes', async () => {
        await ensureAmmoLoaded();
        const t = createTestRoot({ strictMode: true, frameloop: 'demand' });
        const queue = t.container.physics!;
        const scene = (radius: number, mass?: number, friction?: number, enabled = true) => (
            <Entity name="ball">
                <Collision type="sphere" radius={radius} enabled={enabled} />
                <RigidBody type="dynamic" mass={mass} friction={friction} />
            </Entity>
        );
        try {
            await t.render(scene(1, 2, 0.1));
            const ball = t.app.root.findByName('ball') as PcEntity;
            const rebuild = vi.spyOn(t.app.systems.collision!, 'recreatePhysicalShapes');
            const enqueue = vi.spyOn(queue, 'enqueueUpdate');
            await t.rerender(scene(1, 2, 0.1));
            expect(enqueue).not.toHaveBeenCalled();
            await t.rerender(scene(1, 2, 0.1, false));
            expect(ball.collision!.enabled).toBe(false);
            await t.rerender(scene(1, 2, 0.1));
            expect(rebuild).not.toHaveBeenCalled();
            enqueue.mockClear();

            // Hold two updates in one transaction to exercise remove → write and write → remove.
            const pause = vi.spyOn(queue, 'flush').mockReturnValue(undefined);
            await t.rerender(scene(2, 5));
            await t.rerender(scene(3, undefined, 0.7));
            expect(ball.rigidbody!.mass).toBe(2);
            expect(ball.collision!.radius).toBe(1);
            // A custom queue may retain the original key lists until its own flush.
            expect(
                enqueue.mock.calls
                    .filter(([node]) => node.system === 'rigidbody')
                    .map(([, changed, removed]) => [changed, removed])
            ).toEqual([
                [['mass'], ['friction']],
                [['friction'], ['mass']]
            ]);
            pause.mockRestore();
            queue.flush();

            expect(ball.rigidbody!.mass).toBe(1);
            expect(ball.rigidbody!.friction).toBeCloseTo(0.7);
            expect(ball.collision!.radius).toBe(3);
            expect(rebuild).toHaveBeenCalledTimes(1);
            t.stepFrame(1 / 60, false);
        } finally {
            vi.restoreAllMocks();
            await t.unmount();
        }
    });

    it('discards queued edits if an external owner replaces the component before flush', async () => {
        await ensureAmmoLoaded();
        const t = createTestRoot();
        const queue = t.container.physics!;
        const scene = (radius: number) => (
            <Entity name="trigger">
                <Collision type="sphere" radius={radius} />
            </Entity>
        );
        try {
            await t.render(scene(1));
            const trigger = t.app.root.findByName('trigger') as PcEntity;
            const pause = vi.spyOn(queue, 'flush').mockReturnValue(undefined);
            await t.rerender(scene(3));
            pause.mockRestore();
            trigger.removeComponent('collision');
            const replacement = trigger.addComponent('collision', { type: 'sphere', radius: 5 })!;
            const rebuild = vi.spyOn(t.app.systems.collision!, 'recreatePhysicalShapes');
            queue.flush();
            expect(rebuild).not.toHaveBeenCalled();
            expect(replacement.radius).toBe(5);
            await t.rerender(<Entity name="trigger" />);
            expect(trigger.collision).toBe(replacement);
        } finally {
            vi.restoreAllMocks();
            await t.unmount();
        }
    });

    it('shares in-flight Ammo loads and lets a failed factory retry', async () => {
        const ammo = await ensureAmmoLoaded();
        const factory = vi.fn().mockRejectedValueOnce(new Error('failed load')).mockResolvedValue(ammo);
        const failed = loadAmmo({ ammo: factory });
        expect(loadAmmo()).toBe(failed);
        await expect(failed).rejects.toThrow('failed load');

        const retry = loadAmmo({ ammo: factory });
        expect(ensureAmmoLoaded()).toBe(retry);
        await expect(retry).resolves.toBe(ammo);
        expect(loadAmmo({ ammo: factory })).toBe(retry);
        expect(loadAmmo({ ammo })).toBe(retry);
        expect(factory).toHaveBeenCalledTimes(2);
    });

    it('loadAmmo() / ensureAmmoLoaded() loads real sync-ammo once, reuses globalThis.Ammo singleton, and never deletes it', async () => {
        const ammo1 = await loadAmmo();
        const ammo2 = await ensureAmmoLoaded();

        expect(ammo1).toBeDefined();
        expect(ammo2).toBe(ammo1);
        expect((globalThis as Record<string, unknown>).Ammo).toBe(ammo1);
        expect(typeof (ammo1 as { btVector3?: unknown }).btVector3).toBe('function');

        // Verify a real Bullet vector can be constructed and destroyed
        const AmmoCtor = ammo1 as {
            btVector3: new (x: number, y: number, z: number) => { x: () => number; y: () => number; z: () => number };
            destroy: (obj: unknown) => void;
        };
        const vec = new AmmoCtor.btVector3(1, 2, 3);
        expect(vec.x()).toBe(1);
        expect(vec.y()).toBe(2);
        expect(vec.z()).toBe(3);
        AmmoCtor.destroy(vec);

        // Calling loadAmmo() again reuses the exact singleton without deleting globalThis.Ammo
        const ammo3 = await loadAmmo();
        expect(ammo3).toBe(ammo1);
        expect('Ammo' in globalThis).toBe(true);
    });

    it('executes additions (collision deepest-first -> rigidbody -> joint) and removals (joint -> rigidbody -> collision deepest-first) once in resetAfterCommit', async () => {
        await ensureAmmoLoaded();
        const t = createTestRoot({ strictMode: false });
        configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

        const ops: string[] = [];
        const origAdd = PcEntity.prototype.addComponent;
        const origRemove = PcEntity.prototype.removeComponent;

        vi.spyOn(PcEntity.prototype, 'addComponent').mockImplementation(function (
            this: PcEntity,
            type: string,
            data?: Record<string, unknown>
        ) {
            if (type === 'collision' || type === 'rigidbody' || type === 'joint') {
                ops.push(`add:${type}:${this.name}`);
            }
            return origAdd.call(this, type, data);
        });

        vi.spyOn(PcEntity.prototype, 'removeComponent').mockImplementation(function (this: PcEntity, type: string) {
            if (type === 'collision' || type === 'rigidbody' || type === 'joint') {
                ops.push(`remove:${type}:${this.name}`);
            }
            return origRemove.call(this, type);
        });

        // Deliberately author in WORST JSX order: Joint before RigidBody before Collision, parent before child!
        await t.render(
            createElement(
                Entity,
                { name: 'ParentBody', position: [0, 5, 0] },
                createElement(Joint, {}),
                createElement(RigidBody, { type: 'dynamic', mass: 2 }),
                createElement(Collision, { type: 'compound' }),
                createElement(
                    Entity,
                    { name: 'ChildShape', position: [0, 1, 0] },
                    createElement(Collision, { type: 'box', halfExtents: [0.5, 0.5, 0.5] }),
                    createElement(
                        Entity,
                        { name: 'GrandChildShape', position: [0, 2, 0] },
                        createElement(Collision, { type: 'sphere', radius: 0.25 })
                    )
                )
            )
        );

        expect(ops).toEqual([
            'add:collision:GrandChildShape',
            'add:collision:ChildShape',
            'add:collision:ParentBody',
            'add:rigidbody:ParentBody',
            'add:joint:ParentBody'
        ]);

        // Unmount the entire subtree in one commit: removals must run joint -> rigidbody -> collision (deepest-first)
        ops.length = 0;
        await t.render(null);

        expect(ops).toEqual([
            'remove:joint:ParentBody',
            'remove:rigidbody:ParentBody',
            'remove:collision:GrandChildShape',
            'remove:collision:ChildShape',
            'remove:collision:ParentBody'
        ]);

        await t.unmount();
    });

    describe.each([
        { label: 'normal', strictMode: false },
        { label: 'StrictMode', strictMode: true }
    ])('StrictMode & compound colliders in any JSX order ($label)', ({ strictMode }) => {
        it('supports <RigidBody> declared before <Collision> and child <Collision> before parent <RigidBody>', async () => {
            await ensureAmmoLoaded();
            const t = createTestRoot({ strictMode });
            configurePhysicsSystem(t.app, { gravity: new Vec3(0, -10, 0) });

            const singleRef = { current: null as PcEntity | null };
            const compoundRef = { current: null as PcEntity | null };

            await t.render(
                createElement(
                    Entity,
                    { name: 'PhysicsWorld' },
                    // Case 1: RigidBody declared BEFORE Collision on the same entity
                    createElement(
                        Entity,
                        { name: 'FallingBox', position: [0, 10, 0], ref: singleRef },
                        createElement(RigidBody, { type: 'dynamic', mass: 1 }),
                        createElement(Collision, { type: 'box', halfExtents: [0.5, 0.5, 0.5] })
                    ),
                    // Case 2: Child Collision declared BEFORE parent RigidBody and parent compound Collision
                    createElement(
                        Entity,
                        { name: 'CompoundRig', position: [3, 10, 0], ref: compoundRef },
                        createElement(
                            Entity,
                            { name: 'ChildSphere', position: [0, 0.5, 0] },
                            createElement(Collision, { type: 'sphere', radius: 0.4 })
                        ),
                        createElement(RigidBody, { type: 'dynamic', mass: 3 }),
                        createElement(Collision, { type: 'compound' })
                    )
                )
            );

            const box = singleRef.current!;
            const compound = compoundRef.current!;

            expect(box.collision?.shape).toBeTruthy();
            expect(box.rigidbody?.body).toBeTruthy();
            expect(compound.collision?.type).toBe('compound');
            expect(compound.collision?.shape).toBeTruthy();
            expect(compound.rigidbody?.body).toBeTruthy();

            // Step real Ammo simulation: both dynamic bodies fall under gravity without errors
            const boxStartY = box.getPosition().y;
            const compoundStartY = compound.getPosition().y;
            for (let i = 0; i < 10; i++) {
                t.stepFrame(1 / 60);
            }
            expect(box.getPosition().y).toBeLessThan(boxStartY);
            expect(compound.getPosition().y).toBeLessThan(compoundStartY);

            await t.unmount();
        });

        it('safely detaches <Collision> while <RigidBody> remains mounted on the same entity without crashing Ammo', async () => {
            await ensureAmmoLoaded();
            const t = createTestRoot({ strictMode });
            configurePhysicsSystem(t.app, { gravity: [0, -9.81, 0] });

            const entityRef = { current: null as PcEntity | null };

            function PhysicsBox({ hasCollision, halfExtent }: { hasCollision: boolean; halfExtent: number }) {
                return createElement(
                    Entity,
                    { name: 'DynamicBox', position: [0, 5, 0], ref: entityRef },
                    createElement(RigidBody, { type: 'dynamic', mass: 2 }),
                    hasCollision
                        ? createElement(Collision, {
                              type: 'box',
                              halfExtents: [halfExtent, halfExtent, halfExtent]
                          })
                        : null
                );
            }

            await t.render(createElement(PhysicsBox, { hasCollision: true, halfExtent: 0.5 }));
            const entity = entityRef.current!;
            expect(entity.collision?.shape).toBeTruthy();
            expect(entity.rigidbody?.body).toBeTruthy();

            t.stepFrame(1 / 60);

            // Resize collision shape while RigidBody is active (must not leave a freed shape pointer)
            await t.render(createElement(PhysicsBox, { hasCollision: true, halfExtent: 1.25 }));
            expect(entity.collision?.shape).toBeTruthy();
            expect(entity.rigidbody?.body).toBeTruthy();
            expect(() => t.stepFrame(1 / 60)).not.toThrow();

            // Detach <Collision> while keeping <RigidBody> mounted: body must be removed from dynamicsWorld safely
            await t.render(createElement(PhysicsBox, { hasCollision: false, halfExtent: 1.25 }));
            expect(entity.collision).toBeUndefined();
            expect(entity.rigidbody).toBeDefined();
            expect(entity.rigidbody!.body).toBeNull();
            expect(() => {
                t.stepFrame(1 / 60);
                t.stepFrame(1 / 60);
            }).not.toThrow();

            // Re-attaching <Collision> does not crash
            await t.render(createElement(PhysicsBox, { hasCollision: true, halfExtent: 0.75 }));
            expect(entity.collision?.shape).toBeTruthy();
            expect(() => t.stepFrame(1 / 60)).not.toThrow();

            await t.unmount();
        });
    });
});
