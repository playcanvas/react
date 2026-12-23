import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useUpdate } from '../index.ts';
import { getContainerForApp } from '../reconciler/create-root.ts';
import { HOST_ENTITY } from '../reconciler/host-types.ts';
import { getDeviceTracker } from '../runtime/device-tracker.ts';
import { useStore } from '../runtime/store.ts';
import { act, createTestRoot } from '../testing.ts';

function el(type: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    return createElement(type as never, props, ...(children as never[]));
}

describe('Runtime: FrameScheduler, FrameLoopManager, AppStore, DeviceResourceTracker', () => {
    it('frameloop="demand" schedules 0 frames on no-op React re-renders and wakes on real diffs or invalidate()', async () => {
        const rafQueue: FrameRequestCallback[] = [];
        let nextRafId = 1;
        const origRaf = globalThis.requestAnimationFrame;
        const origCancel = globalThis.cancelAnimationFrame;

        (globalThis as unknown as { requestAnimationFrame: typeof requestAnimationFrame }).requestAnimationFrame = (
            cb: FrameRequestCallback
        ) => {
            rafQueue.push(cb);
            return nextRafId++;
        };
        (globalThis as unknown as { cancelAnimationFrame: typeof cancelAnimationFrame }).cancelAnimationFrame = () =>
            undefined;

        try {
            const t = createTestRoot({ frameloop: 'demand', strictMode: true });
            const renderSpy = vi.spyOn(t.app, 'render');

            function Scene({ count, x }: { count: number; x: number }) {
                void count;
                // Inline tuple with identical values across count updates
                return el(HOST_ENTITY, { name: 'box', position: [x, 0, 0] });
            }

            await t.render(createElement(Scene, { count: 0, x: 0 }));
            // Drain initial mount frame
            while (rafQueue.length > 0) {
                const cb = rafQueue.shift()!;
                cb(16);
            }
            renderSpy.mockClear();

            // Re-render React with zero PlayCanvas prop diffs
            await t.render(createElement(Scene, { count: 1, x: 0 }));
            expect(rafQueue.length).toBe(0);
            expect(renderSpy).toHaveBeenCalledTimes(0);

            // Real prop mutation wakes demand loop for 1 frame
            await t.render(createElement(Scene, { count: 1, x: 5 }));
            expect(rafQueue.length).toBe(1);
            const frameCb = rafQueue.shift()!;
            frameCb(32);
            expect(renderSpy).toHaveBeenCalledTimes(1);
            expect(rafQueue.length).toBe(0);

            // Explicit invalidate() wakes demand loop again
            t.root.invalidate(1);
            expect(rafQueue.length).toBe(1);
            rafQueue.shift()!(48);
            expect(renderSpy).toHaveBeenCalledTimes(2);
            expect(rafQueue.length).toBe(0);

            await t.unmount();
        } finally {
            (globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = origRaf;
            (globalThis as unknown as { cancelAnimationFrame: unknown }).cancelAnimationFrame = origCancel;
        }
    });

    it('useUpdate runs in priority + mount order with zero re-subscriptions on inline closures', async () => {
        const t = createTestRoot({ frameloop: 'manual', strictMode: true });
        const log: string[] = [];

        function Runner({ multiplier }: { multiplier: number }) {
            useUpdate(() => {
                log.push(`late:${multiplier}`);
            }, 10);
            useUpdate(() => {
                log.push(`early:${multiplier}`);
            }, -5);
            return null;
        }

        await t.render(createElement(Runner, { multiplier: 1 }));
        t.stepFrame(0.016);
        expect(log).toEqual(['early:1', 'late:1']);

        log.length = 0;
        await t.render(createElement(Runner, { multiplier: 2 }));
        t.stepFrame(0.016);
        expect(log).toEqual(['early:2', 'late:2']);

        await t.unmount();
    });

    it('useStore isolates subscribers from unrelated store state updates', async () => {
        const t = createTestRoot({ frameloop: 'manual' });
        let renders = 0;

        function DprReader() {
            renders++;
            const dpr = useStore((s) => s.dpr);
            return el(HOST_ENTITY, { name: `dpr-${dpr}` });
        }

        await t.render(createElement(DprReader));
        expect(renders).toBe(1);

        // Updating an unrelated slice must NOT re-render DprReader
        const store = getContainerForApp(t.app)!.store!;
        await act(async () => {
            store.setState({ loadingProgress: 0.5 });
        });
        expect(renders).toBe(1);

        // Updating dpr DOES re-render DprReader
        await act(async () => {
            store.setState({ dpr: 2 });
        });
        expect(renders).toBe(2);
        expect(t.app.root.findByName('dpr-2')).not.toBeNull();

        await t.unmount();
    });

    it('DeviceResourceTracker destroys tracked resources idempotently before/on graphicsDevice destroy', async () => {
        const t = createTestRoot({ frameloop: 'manual' });
        const tracker = getDeviceTracker(t.app);

        const destroyOrder: string[] = [];
        let callsA = 0;
        const resA = {
            destroy() {
                callsA++;
                destroyOrder.push('A');
            }
        };
        const resB = {
            destroy() {
                destroyOrder.push('B');
            }
        };

        const untrackA = tracker.track(resA);
        tracker.track(resB);

        // Manually calling destroy & untrackA leaves only resB for device destroy
        resA.destroy();
        untrackA();

        await t.unmount();
        expect(callsA).toBe(1);
        expect(destroyOrder).toEqual(['A', 'B']);
    });
});
