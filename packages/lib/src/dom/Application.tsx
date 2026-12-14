import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

import { fullPreset } from '../runtime/presets.ts';

import { AppBase, CanvasRuntime, getClientSnapshot, getServerSnapshot, subscribeClient } from './AppBase.tsx';
import type { AppBaseProps } from './AppBase.tsx';
import { BridgeHost } from './bridge.tsx';
import { OverlayHost } from './Html.tsx';
import { createOverlayStore } from './overlay-store.ts';

export type ApplicationProps = Omit<AppBaseProps, 'OverlayHostComponent'>;

export interface ApplicationWithoutCanvasProps extends Omit<ApplicationProps, 'className' | 'style' | 'canvasRef'> {
    canvas: HTMLCanvasElement | null;
    overlayContainer?: HTMLElement | null;
}

/**
 * Batteries-included PlayCanvas React `<Application>` component defaulting to `fullPreset`
 * with Single-Tree `<Html>` / `<DomPortal>` overlay support.
 */
export function Application({ presets = fullPreset, ...rest }: ApplicationProps): ReactNode {
    return <AppBase presets={presets} OverlayHostComponent={OverlayHost} {...rest} />;
}

/**
 * Mounts the bridged PlayCanvas reconciler root onto a user-provided `<canvas>` element
 * without rendering its own `<canvas>` or wrapper container.
 */
export function ApplicationWithoutCanvas({
    canvas,
    overlayContainer,
    presets = fullPreset,
    fallback,
    ...options
}: ApplicationWithoutCanvasProps): ReactNode {
    const isClient = useSyncExternalStore(subscribeClient, getClientSnapshot, getServerSnapshot);
    const [overlayStore] = useState(createOverlayStore);
    const [pending, setPending] = useState(false);

    const overlayTarget = overlayContainer ?? canvas?.parentElement ?? null;

    if (!isClient) {
        return null;
    }

    return (
        <>
            <OverlayHost store={overlayStore} container={overlayTarget} />
            {pending && fallback != null ? fallback : null}
            <BridgeHost contexts={options.contexts}>
                <CanvasRuntime
                    {...options}
                    canvas={canvas}
                    presets={presets}
                    overlayStore={overlayStore}
                    pending={pending}
                    onPending={setPending}
                />
            </BridgeHost>
        </>
    );
}
