import {
    AppBase,
    AppOptions,
    CameraComponentSystem,
    CollisionComponentSystem,
    LightComponentSystem,
    NullGraphicsDevice,
    RenderComponentSystem,
    RigidBodyComponentSystem
} from 'playcanvas';
import { Activity, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import * as PublicApi from '../index.ts';
import { Collision, Entity, RigidBody, createRoot, loadAmmo, useResource } from '../index.ts';
import { getContainerForApp } from '../reconciler/create-root.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import * as TestingApi from '../testing.ts';
import { act, createTestRoot } from '../testing.ts';

describe('Public API surface contract', () => {
    it('exports only the curated public API from @playcanvas/react (update deliberately on API changes)', () => {
        expect(Object.keys(PublicApi).sort()).toEqual([
            'Anim',
            'Application',
            'ApplicationWithoutCanvas',
            'AudioListener',
            'Button',
            'Camera',
            'Collision',
            'DomPortal',
            'Element',
            'Entity',
            'Environment',
            'Fog',
            'GSplat',
            'Joint',
            'LayoutChild',
            'LayoutGroup',
            'Light',
            'Model',
            'Node',
            'ParticleSystem',
            'Render',
            'RigidBody',
            'Scene',
            'Screen',
            'Script',
            'ScrollView',
            'Scrollbar',
            'ShaderMaterial',
            'Sky',
            'Sound',
            'Sprite',
            'StandardMaterial',
            'configureDecoders',
            'createComponent',
            'createPortal',
            'createResource',
            'createRoot',
            'flushSync',
            'loadAmmo',
            'preloadAsset',
            'useAdvance',
            'useAnimation',
            'useApp',
            'useAsset',
            'useAssetStatus',
            'useAssets',
            'useAudio',
            'useBinary',
            'useEnvAtlas',
            'useFont',
            'useInvalidate',
            'useJson',
            'useLoadingProgress',
            'useMaterial',
            'useModel',
            'useResource',
            'useShaderMaterial',
            'useSplat',
            'useSprite',
            'useTexture',
            'useTextureAtlas',
            'useUpdate'
        ]);
    });

    it('exports only the public test harness from @playcanvas/react/testing', () => {
        expect(Object.keys(TestingApi).sort()).toEqual(['act', 'createTestRoot']);
    });

    it('createRoot() seals container/store internals and configures pointer, physics, and frameloop on a hand-built AppBase', async () => {
        await loadAmmo();

        const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
        const canvas = {
            width: 640,
            height: 480,
            clientWidth: 640,
            clientHeight: 480,
            style: {},
            getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 480, right: 640, bottom: 480 }),
            addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
                let set = listeners.get(type);
                if (!set) {
                    set = new Set();
                    listeners.set(type, set);
                }
                set.add(listener);
            },
            removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
                listeners.get(type)?.delete(listener);
            }
        } as unknown as HTMLCanvasElement;

        const app = new AppBase(canvas);
        const options = new AppOptions();
        options.graphicsDevice = new NullGraphicsDevice(canvas);
        options.componentSystems = [
            CameraComponentSystem,
            LightComponentSystem,
            RenderComponentSystem,
            CollisionComponentSystem,
            RigidBodyComponentSystem
        ];
        app.init(options);

        const root = createRoot(app, {
            frameloop: 'manual',
            pointer: { canvas },
            physics: { gravity: [0, -3.5, 0] },
            attachInputListeners: false
        });

        try {
            // Public handle exposes only app, render, unmount, invalidate, advance (no container/store leaks)
            expect(Object.keys(root).sort()).toEqual(['advance', 'app', 'invalidate', 'render', 'unmount']);
            expect('container' in root).toBe(false);
            expect('store' in root).toBe(false);

            // Physics is configured and marked ready in the internal store
            expect(app.systems.rigidbody?.gravity.y).toBeCloseTo(-3.5);
            expect(getContainerForApp(app)?.store?.getState().physicsReady).toBe(true);

            const onClick = vi.fn();
            await act(async () => {
                root.render(
                    <Entity name="crate" position={[0, 5, 0]} onClick={onClick}>
                        <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />
                        <RigidBody type="dynamic" mass={1} />
                    </Entity>
                );
            });

            // Pointer listeners attached automatically on the supplied canvas
            expect((listeners.get('pointerdown')?.size ?? 0) > 0).toBe(true);

            // Manual stepping via root.advance() drives physics
            const crate = app.root.findByName('crate')!;
            const startY = crate.getPosition().y;
            root.advance(1 / 60, false);
            root.advance(1 / 60, false);
            expect(crate.getPosition().y).toBeLessThan(startY);
        } finally {
            await act(async () => {
                root.unmount();
            });
            // Pointer listeners cleaned up on unmount
            expect(listeners.get('pointerdown')?.size ?? 0).toBe(0);
            app.destroy();
        }
    });

    it('createRoot(app, { pointer: true }) resolves app.graphicsDevice.canvas automatically', async () => {
        const listeners = new Map<string, number>();
        const canvas = {
            width: 320,
            height: 240,
            clientWidth: 320,
            clientHeight: 240,
            style: {},
            addEventListener(type: string) {
                listeners.set(type, (listeners.get(type) ?? 0) + 1);
            },
            removeEventListener(type: string) {
                listeners.set(type, Math.max(0, (listeners.get(type) ?? 0) - 1));
            }
        } as unknown as HTMLCanvasElement;

        const app = new AppBase(canvas);
        const options = new AppOptions();
        options.graphicsDevice = new NullGraphicsDevice(canvas);
        app.init(options);

        const root = createRoot(app, { frameloop: 'manual', pointer: true, attachInputListeners: false });
        try {
            await act(async () => {
                root.render(<Entity name="clickable" onClick={() => undefined} />);
            });
            expect(listeners.get('pointerdown')).toBe(1);
        } finally {
            await act(async () => {
                root.unmount();
            });
            expect(listeners.get('pointerdown')).toBe(0);
            app.destroy();
        }
    });
});

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('useResource ($label)', ({ strictMode }) => {
    it('creates synchronously, survives StrictMode, disposes on deps change and unmount, and is device-destroy safe', async () => {
        const t = createTestRoot({ strictMode });
        const created: number[] = [];
        const destroyed: number[] = [];
        const seenIds: number[] = [];

        function Scene({ seed }: { seed: number }) {
            const res = useResource(() => {
                created.push(seed);
                return {
                    id: seed,
                    destroy() {
                        destroyed.push(seed);
                    }
                };
            }, [seed]);
            return (
                <Entity
                    name={`res-${res.id}`}
                    ref={(e) => {
                        if (e) seenIds.push(res.id);
                    }}
                />
            );
        }

        await t.render(<Scene seed={1} />);
        expect(seenIds.at(-1)).toBe(1);
        expect(t.app.root.findByName('res-1')).toBeTruthy();
        await Promise.resolve();
        // Surviving StrictMode simulated unmount/remount must NOT prematurely destroy resource 1
        expect(destroyed).toEqual([]);

        // Changing deps allocates resource 2 and disposes resource 1
        await t.rerender(<Scene seed={2} />);
        await Promise.resolve();
        expect(seenIds.at(-1)).toBe(2);
        expect(t.app.root.findByName('res-2')).toBeTruthy();
        expect(destroyed).toEqual([1]);

        // Device teardown flushes resource 2 once; subsequent React unmount must NOT double-destroy
        getDeviceTracker(t.app).flush();
        expect(destroyed).toEqual([1, 2]);

        await t.unmount();
        await Promise.resolve();
        expect(destroyed).toEqual([1, 2]);
    });

    it('supports custom dispose callbacks for resource collections and recovers after <Activity mode="hidden">', async () => {
        const t = createTestRoot({ strictMode });
        let nextId = 1;
        const disposedIds: number[] = [];
        const seenIds: number[] = [];

        function BagOwner() {
            const bag = useResource(
                () => ({ a: nextId++, b: nextId++ }),
                [],
                (items) => {
                    disposedIds.push(items.a, items.b);
                }
            );
            seenIds.push(bag.a);
            return <Entity name={`bag-${bag.a}`} />;
        }

        const renderMode = (mode: 'visible' | 'hidden') => createElement(Activity, { mode }, createElement(BagOwner));

        await t.render(renderMode('visible'));
        const firstA = seenIds.at(-1)!;
        await Promise.resolve();
        expect(disposedIds).toEqual([]);

        // Hiding disposes the resource bag once
        await t.rerender(renderMode('hidden'));
        await Promise.resolve();
        expect(disposedIds).toEqual([firstA, firstA + 1]);

        // Revealing allocates a fresh bag and tracks it cleanly until unmount
        await t.rerender(renderMode('visible'));
        await Promise.resolve();
        const secondA = seenIds.at(-1)!;
        expect(secondA).toBeGreaterThan(firstA);
        expect(t.app.root.findByName(`bag-${secondA}`)).toBeTruthy();

        await t.unmount();
        await Promise.resolve();
        expect(disposedIds).toEqual([firstA, firstA + 1, secondA, secondA + 1]);
    });
});
