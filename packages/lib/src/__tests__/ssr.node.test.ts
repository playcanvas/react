import { describe, expect, it } from 'vitest';

describe('SSR & zero import-time side effects', () => {
    it('importing core.ts in plain Node touches zero DOM globals and constructs zero PlayCanvas instances', async () => {
        // Verify we are genuinely in plain Node (no jsdom)
        expect(typeof (globalThis as Record<string, unknown>).window).toBe('undefined');
        expect(typeof (globalThis as Record<string, unknown>).document).toBe('undefined');

        // Pre-load third-party deps whose own module init does an SSR-safe
        // `typeof window !== 'undefined'` check (`playcanvas` platform.js and
        // `its-fine`'s isomorphic layout effect), then verify `@playcanvas/react/core`
        // itself touches zero DOM globals and runs zero PlayCanvas constructors.
        const pc = await import('playcanvas');
        await import('its-fine');
        expect(pc.AppBase.getApplication()).toBeUndefined();

        const touchedDomGlobals: string[] = [];
        const domKeys = ['window', 'document', 'HTMLElement', 'HTMLCanvasElement'] as const;

        for (const key of domKeys) {
            Object.defineProperty(globalThis, key, {
                configurable: true,
                get() {
                    touchedDomGlobals.push(key);
                    return undefined;
                }
            });
        }

        try {
            const core = await import('../core.ts');

            expect(typeof core.createRoot).toBe('function');
            expect(typeof core.createPortal).toBe('function');
            expect(typeof core.composePresets).toBe('function');
            expect(core.HOST_ENTITY).toBe('pc-entity');

            // Zero PlayCanvas AppBase / GraphicsDevice instantiated at module import
            expect(pc.AppBase.getApplication()).toBeUndefined();
            // Zero DOM globals read during `@playcanvas/react/core` module evaluation
            expect(touchedDomGlobals).toEqual([]);
        } finally {
            for (const key of domKeys) {
                delete (globalThis as Record<string, unknown>)[key];
            }
        }
    });
});
