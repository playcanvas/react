import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';

import { BridgeHost } from './bridge.tsx';
import { CanvasRuntime } from './CanvasRuntime.tsx';
import type { SceneProps } from './CanvasRuntime.tsx';
import { OverlayHost } from './DomPortal.tsx';
import { createOverlayStore } from './overlay-store.ts';

const subscribeNever = (): (() => void) => () => undefined;
const useIsClient = (): boolean =>
    useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false
    );

const CONTAINER_STYLE: CSSProperties = { position: 'relative', width: '100%', height: '100%' };
const CANVAS_STYLE: CSSProperties = { display: 'block', width: '100%', height: '100%' };
const OVERLAY_STYLE: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' };
const FALLBACK_STYLE: CSSProperties = { position: 'absolute', inset: 0 };

export interface ApplicationProps extends SceneProps {
    /** Shown over the canvas while something in the scene suspends, such as an asset that is loading. */
    fallback?: ReactNode;
    className?: string;
    style?: CSSProperties;
    canvasRef?: Ref<HTMLCanvasElement>;
}

export interface ApplicationWithoutCanvasProps extends SceneProps {
    canvas: HTMLCanvasElement | null;
    overlayContainer?: HTMLElement | null;
    fallback?: ReactNode;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): (() => void) | undefined {
    if (typeof ref === 'function') {
        const cleanup = ref(value);
        return typeof cleanup === 'function' ? cleanup : undefined;
    }
    if (ref) {
        ref.current = value;
    }
    return undefined;
}

/**
 * Renders a canvas that fills its container, and its children as a PlayCanvas scene. Every engine
 * component system and resource handler is available.
 */
export function Application({ fallback, className, style, canvasRef, ...sceneProps }: ApplicationProps): ReactNode {
    const isClient = useIsClient();
    const [overlayStore] = useState(createOverlayStore);
    const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
    const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
    const [pending, setPending] = useState(false);
    const latestCanvasRef = useRef(canvasRef);
    const canvasRefCleanup = useRef<(() => void) | undefined>(undefined);

    useLayoutEffect(() => {
        latestCanvasRef.current = canvasRef;
    });

    const attachCanvas = useCallback((element: HTMLCanvasElement | null) => {
        setCanvas(element);
        if (canvasRefCleanup.current) {
            canvasRefCleanup.current();
            canvasRefCleanup.current = undefined;
        } else if (element === null) {
            assignRef(latestCanvasRef.current, null);
        }
        if (element !== null) {
            canvasRefCleanup.current = assignRef(latestCanvasRef.current, element);
        }
    }, []);

    return (
        <div className={className} style={style ? { ...CONTAINER_STYLE, ...style } : CONTAINER_STYLE}>
            <canvas ref={attachCanvas} style={CANVAS_STYLE} />
            <div ref={setOverlay} style={OVERLAY_STYLE} />
            {isClient && (
                <>
                    <OverlayHost store={overlayStore} container={overlay} />
                    {pending && fallback != null && <div style={FALLBACK_STYLE}>{fallback}</div>}
                    <BridgeHost>
                        <CanvasRuntime
                            {...sceneProps}
                            canvas={canvas}
                            overlayStore={overlayStore}
                            onPending={setPending}
                        />
                    </BridgeHost>
                </>
            )}
        </div>
    );
}

/** Like `<Application>`, but on a `<canvas>` you render yourself. */
export function ApplicationWithoutCanvas({
    canvas,
    overlayContainer,
    fallback,
    ...sceneProps
}: ApplicationWithoutCanvasProps): ReactNode {
    const isClient = useIsClient();
    const [overlayStore] = useState(createOverlayStore);
    const [pending, setPending] = useState(false);

    if (!isClient) {
        return null;
    }

    return (
        <>
            <OverlayHost store={overlayStore} container={overlayContainer ?? canvas?.parentElement ?? null} />
            {pending && fallback != null ? fallback : null}
            <BridgeHost>
                <CanvasRuntime {...sceneProps} canvas={canvas} overlayStore={overlayStore} onPending={setPending} />
            </BridgeHost>
        </>
    );
}
