import type { AppBase } from 'playcanvas';

export interface MaxPixelRatioHandle {
    update: (maxPixelRatio?: number) => void;
    dispose: () => void;
}

const NOOP_HANDLE: MaxPixelRatioHandle = {
    update: () => undefined,
    dispose: () => undefined
};

interface LegacyMediaQueryList {
    addListener?: (listener: () => void) => void;
    removeListener?: (listener: () => void) => void;
}

/**
 * Synchronizes `app.graphicsDevice.maxPixelRatio` with the display's `devicePixelRatio`
 * clamped by `maxPixelRatio`. Tracks display DPR changes via `matchMedia` (re-arming
 * on each change) and restores the DPR cap after WebGPU device loss recovery.
 *
 * Safe no-op in non-browser environments where `window` is undefined.
 */
export function attachMaxPixelRatio(
    app: AppBase,
    maxPixelRatio?: number,
    onChange?: (dpr: number) => void
): MaxPixelRatioHandle {
    if (typeof window === 'undefined' || !app.graphicsDevice) {
        return NOOP_HANDLE;
    }

    const gd = app.graphicsDevice;
    let currentMax = maxPixelRatio;
    let lastReported: number | undefined;
    let disposed = false;
    let mediaQuery: MediaQueryList | null = null;

    const apply = (): void => {
        if (disposed || !app.graphicsDevice) {
            return;
        }
        const deviceDpr = window.devicePixelRatio || 1;
        const cap = currentMax !== undefined && Number.isFinite(currentMax) && currentMax > 0 ? currentMax : Infinity;
        const effective = Math.min(deviceDpr, cap);

        app.graphicsDevice.maxPixelRatio = effective;

        if (
            typeof app.updateCanvasSize === 'function' &&
            typeof app.graphicsDevice.resizeCanvas === 'function' &&
            app.graphicsDevice.canvas
        ) {
            app.updateCanvasSize();
        }

        if (effective !== lastReported) {
            lastReported = effective;
            onChange?.(effective);
        }
    };

    const disarmMediaQuery = (): void => {
        if (!mediaQuery) {
            return;
        }
        if (typeof mediaQuery.removeEventListener === 'function') {
            mediaQuery.removeEventListener('change', onMediaChange);
        } else {
            (mediaQuery as unknown as LegacyMediaQueryList).removeListener?.(onMediaChange);
        }
        mediaQuery = null;
    };

    const armMediaQuery = (): void => {
        disarmMediaQuery();
        if (disposed || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        const mql = window.matchMedia(`(resolution: ${dpr}dppx)`);
        if (!mql) {
            return;
        }
        mediaQuery = mql;
        if (typeof mql.addEventListener === 'function') {
            mql.addEventListener('change', onMediaChange, { once: true });
        } else {
            (mql as unknown as LegacyMediaQueryList).addListener?.(onMediaChange);
        }
    };

    const onMediaChange = (): void => {
        if (disposed) {
            return;
        }
        apply();
        armMediaQuery();
    };

    // WORKAROUND(playcanvas): WebgpuGraphicsDevice.initDeviceCaps() resets
    // `maxPixelRatio = 1` during device-loss recovery right before firing 'devicerestored'.
    const onDeviceRestored = (): void => {
        if (disposed) {
            return;
        }
        apply();
    };

    if (typeof gd.on === 'function') {
        gd.on('devicerestored', onDeviceRestored);
    }

    apply();
    armMediaQuery();

    return {
        update(nextMaxPixelRatio?: number): void {
            if (disposed) {
                return;
            }
            currentMax = nextMaxPixelRatio;
            apply();
        },
        dispose(): void {
            if (disposed) {
                return;
            }
            disposed = true;
            disarmMediaQuery();
            if (typeof gd.off === 'function') {
                gd.off('devicerestored', onDeviceRestored);
            }
        }
    };
}
