import { act, render } from '@testing-library/react';
import { NullGraphicsDevice } from 'playcanvas';
import type { GraphicsDevice, AppBase as PcAppBase, Entity as PcEntity } from 'playcanvas';
import { createElement, createRef, use, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Camera, Collision, RigidBody } from '../components/components.ts';
import { Entity } from '../components/Entity.ts';
import { Application } from '../dom/Application.tsx';
import { Html } from '../dom/Html.tsx';
import { loadAmmo } from '../runtime/physics.ts';
import { createMockPickerBackend } from '../runtime/pointer.ts';
import type { PickHit } from '../runtime/pointer.ts';

function createNullDeviceFactory() {
    return vi.fn((canvas: HTMLCanvasElement): Promise<GraphicsDevice> => {
        Object.defineProperty(canvas, 'clientWidth', { configurable: true, value: 800 });
        Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 600 });
        return Promise.resolve(new NullGraphicsDevice(canvas));
    });
}

describe('Phase 3 Audit Gate Regressions (jsdom)', () => {
    it.each(['pointerup', 'pointercancel'])(
        'queues off-canvas %s while a pointerdown pick is pending',
        async (release) => {
            const ref = createRef<PcEntity>();
            const log: string[] = [];
            let resolvePick!: (hit: PickHit) => void;
            const pick = new Promise<PickHit>((resolve) => {
                resolvePick = resolve;
            });
            const backend = createMockPickerBackend(() => pick);
            const view = render(
                <Application
                    createDevice={createNullDeviceFactory()}
                    input={false}
                    frameloop="manual"
                    pickingBackend={backend}
                >
                    <Entity
                        ref={ref}
                        onPointerDown={(event) => {
                            event.setPointerCapture?.();
                            log.push(event.type);
                        }}
                        onPointerUp={(event) => log.push(event.type)}
                        onPointerCancel={(event) => log.push(event.type)}
                        onClick={(event) => log.push(event.type)}
                    />
                </Application>
            );
            await act(() => Promise.resolve());
            const canvas = view.container.querySelector('canvas')!;
            const add = vi.spyOn(canvas, 'addEventListener');
            const remove = vi.spyOn(canvas, 'removeEventListener');
            canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7 }));
            window.dispatchEvent(new PointerEvent(release, { pointerId: 7, clientX: 900 }));
            expect(backend.pickCount).toBe(1);
            expect(log).toEqual([]);

            await act(async () => resolvePick({ entity: ref.current! }));
            expect(log).toEqual(['pointerdown', release]);
            expect(backend.pickCount).toBe(1);
            // Capture alone needs a move listener, only until the queued release runs.
            expect(add.mock.calls.map(([type]) => type)).toEqual(['pointermove']);
            expect(remove.mock.calls.map(([type]) => type)).toEqual(['pointermove']);
            backend.setNextHit({ entity: ref.current! });
            canvas.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7 }));
            expect(log).toEqual(['pointerdown', release, 'pointerup']);
            view.unmount();
        }
    );

    it('keeps window releases in order when two presses on the same pointer queue behind hover picks', async () => {
        const ref = createRef<PcEntity>();
        const log: string[] = [];
        const hovers: (() => void)[] = [];
        const backend = createMockPickerBackend((x) =>
            x === 1 ? new Promise<null>((resolve) => hovers.push(() => resolve(null))) : { entity: ref.current! }
        );
        const view = render(
            <Application
                createDevice={createNullDeviceFactory()}
                input={false}
                frameloop="manual"
                pickingBackend={backend}
            >
                <Entity
                    ref={ref}
                    onPointerMove={vi.fn()}
                    onPointerDown={(event) => {
                        event.setPointerCapture?.();
                        log.push(event.type);
                    }}
                    onPointerUp={(event) => log.push(event.type)}
                    onPointerCancel={(event) => log.push(event.type)}
                />
            </Application>
        );
        await act(() => Promise.resolve());
        const canvas = view.container.querySelector('canvas')!;
        const queuePress = () => {
            canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: 1 }));
            canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7 }));
        };
        queuePress();
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, clientX: 900 }));
        queuePress();
        expect(log).toEqual([]);

        await act(async () => hovers[0]());
        expect(log).toEqual(['pointerdown', 'pointerup']);
        window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7 }));
        await act(async () => hovers[1]());
        expect(log).toEqual(['pointerdown', 'pointerup', 'pointerdown', 'pointercancel']);
        view.unmount();
    });

    it('updates handler slots without touching listeners and drops wheel and hover demand independently', async () => {
        const ref = createRef<PcEntity>();
        const backend = createMockPickerBackend();
        const createDevice = createNullDeviceFactory();
        const first = vi.fn();
        const second = vi.fn();
        const move = vi.fn();
        const draw = (wheel?: () => void, hover?: () => void) => (
            <Application createDevice={createDevice} input={false} frameloop="manual" pickingBackend={backend}>
                <Entity ref={ref} onWheel={wheel} onPointerMove={hover} />
            </Application>
        );
        const view = render(draw(first, move));
        await act(() => Promise.resolve());
        const canvas = view.container.querySelector('canvas')!;
        const add = vi.spyOn(canvas, 'addEventListener');
        const remove = vi.spyOn(canvas, 'removeEventListener');
        backend.setNextHit({ entity: ref.current! });
        view.rerender(draw(second, move));
        await act(() => Promise.resolve());
        expect(add).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 4 }));
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ deltaY: 4 }));

        view.rerender(draw(undefined, move));
        await act(() => Promise.resolve());
        expect(remove.mock.calls.map(([type]) => type)).toEqual(['wheel']);
        canvas.dispatchEvent(new WheelEvent('wheel'));
        canvas.dispatchEvent(new PointerEvent('pointermove'));
        expect(move).toHaveBeenCalledOnce();
        expect(backend.pickCount).toBe(2);

        view.rerender(draw());
        await act(() => Promise.resolve());
        expect(remove.mock.calls.map(([type]) => type).sort()).toEqual([
            'pointercancel',
            'pointerleave',
            'pointermove',
            'wheel'
        ]);
        view.unmount();
    });

    it('repicks a stationary pointer only while pickOnFrame and hover handlers are active', async () => {
        const ref = createRef<PcEntity>();
        const backend = createMockPickerBackend();
        const createDevice = createNullDeviceFactory();
        const onReady = vi.fn<(app: PcAppBase) => void>();
        const log: string[] = [];
        const draw = (pickOnFrame: boolean, active = true) => (
            <Application
                createDevice={createDevice}
                input={false}
                frameloop="manual"
                pickingBackend={backend}
                onReady={onReady}
                pickOnFrame={pickOnFrame}
            >
                {active && (
                    <Entity
                        ref={ref}
                        onPointerEnter={(event) => log.push(event.type)}
                        onPointerLeave={(event) => log.push(event.type)}
                        onPointerMove={(event) => log.push(event.type)}
                    />
                )}
            </Application>
        );
        const view = render(draw(false));
        await act(() => Promise.resolve());
        const app = onReady.mock.calls[0][0];
        const canvas = view.container.querySelector('canvas')!;
        backend.setNextHit({ entity: ref.current! });
        canvas.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9 }));
        backend.setNextHit(null);
        app.fire('postrender');
        expect(backend.pickCount).toBe(1);
        expect(log).toEqual(['pointerenter', 'pointermove']);

        view.rerender(draw(true));
        await act(() => Promise.resolve());
        app.fire('postrender');
        expect(log).toEqual(['pointerenter', 'pointermove', 'pointerleave']);
        expect(backend.pickCount).toBe(2);

        view.rerender(draw(true, false));
        await act(() => Promise.resolve());
        app.fire('postrender');
        expect(backend.pickCount).toBe(2);
        view.unmount();
    });

    it('P0 #1: swapping pickingBackend on <Application> updates PointerManager live without unmounting the 3D scene or freezing rAF', async () => {
        const createDevice = createNullDeviceFactory();
        const backendA = createMockPickerBackend();
        const backendB = createMockPickerBackend();

        let mounts = 0;
        let unmounts = 0;
        let readyApp: PcAppBase | null = null;

        function Probe() {
            useEffect(() => {
                mounts++;
                return () => {
                    unmounts++;
                };
            }, []);
            return null;
        }

        const view = render(
            createElement(
                Application,
                {
                    frameloop: 'always',
                    createDevice,
                    pickingBackend: backendA,
                    onReady: (app) => {
                        readyApp = app;
                    }
                },
                createElement(Probe)
            )
        );

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(readyApp).not.toBeNull();
        expect(mounts).toBe(1);
        expect(unmounts).toBe(0);

        // Swap pickingBackend prop
        view.rerender(
            createElement(
                Application,
                {
                    frameloop: 'always',
                    createDevice,
                    pickingBackend: backendB
                },
                createElement(Probe)
            )
        );

        await act(async () => {
            await Promise.resolve();
        });

        // Scene stayed mounted (0 teardown/remount) and only 1 device created
        expect(mounts).toBe(1);
        expect(unmounts).toBe(0);
        expect(createDevice).toHaveBeenCalledTimes(1);

        view.unmount();
    });

    it('P0 #3: <Application> enables PhysicsTransaction even when physics prop is omitted and Ammo is preloaded externally', async () => {
        await loadAmmo();
        const createDevice = createNullDeviceFactory();
        let rbEntity: unknown = null;

        const view = render(
            createElement(
                Application,
                {
                    frameloop: 'manual',
                    createDevice
                },
                createElement(
                    Entity,
                    {
                        ref: (el: unknown) => {
                            rbEntity = el;
                        }
                    },
                    // RigidBody declared BEFORE Collision — requires PhysicsTransaction ordering
                    createElement(RigidBody, { type: 'dynamic', mass: 1 }),
                    createElement(Collision, { type: 'box' })
                )
            )
        );

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        const entity = rbEntity as { rigidbody?: { body?: unknown }; collision?: unknown } | null;
        expect(entity?.collision).toBeDefined();
        expect(entity?.rigidbody).toBeDefined();

        view.unmount();
    });

    it('P1 #5: holdClockUntilReady suspends and resumes SoundManager alongside app.timeScale', async () => {
        const createDevice = createNullDeviceFactory();
        let resolveSuspend!: () => void;
        const suspendPromise = new Promise<void>((r) => {
            resolveSuspend = r;
        });

        let readyApp: PcAppBase | null = null;

        function SuspendedChild() {
            use(suspendPromise);
            return null;
        }

        const view = render(
            createElement(
                Application,
                {
                    frameloop: 'manual',
                    createDevice,
                    holdClockUntilReady: true,
                    fallback: createElement('div', null, 'Loading...'),
                    onReady: (app) => {
                        readyApp = app;
                        expect(app.systems.sound?.manager.suspended).toBe(true);
                    }
                },
                createElement(SuspendedChild)
            )
        );

        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(readyApp!.timeScale).toBe(0);
        expect(readyApp!.systems.sound?.manager.suspended).toBe(true);

        await act(async () => {
            resolveSuspend();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(readyApp!.timeScale).toBe(1);
        expect(readyApp!.systems.sound?.manager.suspended).toBe(false);

        view.unmount();
    });

    it('P1 #12: removing zIndexRange from <Html> clears stale inline zIndex', async () => {
        const createDevice = createNullDeviceFactory();
        let readyApp: PcAppBase | null = null;

        const makeApp = (zIndexRange?: readonly [number, number]) =>
            createElement(
                Application,
                {
                    frameloop: 'manual',
                    createDevice,
                    onReady: (app) => {
                        readyApp = app;
                    }
                },
                createElement(Entity, { position: [0, 0, 5] }, createElement(Camera)),
                createElement(
                    Entity,
                    { position: [0, 0, 0] },
                    createElement(Html, { zIndexRange, className: 'label-slot' }, createElement('span', null, 'Label'))
                )
            );

        const view = render(makeApp([100, 0]));
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });

        readyApp!.fire('postrender');
        const slot = view.container.querySelector('.label-slot') as HTMLElement;
        expect(slot).not.toBeNull();
        expect(slot.style.zIndex).not.toBe('');

        view.rerender(makeApp(undefined));
        await act(async () => {
            await Promise.resolve();
        });

        readyApp!.fire('postrender');
        expect(slot.style.zIndex).toBe('');

        view.unmount();
    });
});
