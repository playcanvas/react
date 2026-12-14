'use client';

import {
    AppBase,
    Entity,
    GSplat,
    getAssetCache,
    splatPreset,
    useApp,
    useAssetStatus,
    useSplat
} from '@playcanvas/react/core';
import type { AssetSource } from '@playcanvas/react/core';
import type { AppBase as PcAppBase } from 'playcanvas';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { TooltipProvider } from '@components/ui/tooltip';
import { cn } from '@lib/utils';

import { HelpDialog } from './help-dialog.tsx';
import { useSubscribe } from './hooks/use-subscribe.ts';
import { SmartCamera } from './smart-camera.tsx';
import { AssetViewerProvider, useAssetViewer, useTimeline } from './splat-viewer-context.tsx';
import type { AnimationTrack } from './utils/animation.ts';
export type CameraMode = 'orbit' | 'fly';

type CameraControlsProps = {
    /**
     * The type of camera controls to use.
     *
     * - `orbit`: An orbit camera that follows the splat.
     * - `fly`: A fly camera that follows the splat.
     *
     * @defaultValue 'orbit'
     */
    mode?: CameraMode;

    /**
     * The default mode of the camera.
     *
     * @defaultValue 'orbit'
     */
    defaultMode?: CameraMode;
};

type SplatViewerComponentProps = CameraControlsProps & {
    /**
     * The url of an image to display whilst the asset is loading.
     */
    src: string | Record<string, unknown>;
    /**
     * The style of the camera to use.
     *
     * - `paris`: A warm saturated style.
     * - `neutral`: A neutral style.
     * - `noir`: A black/white style.
     *
     * @defaultValue 'neutral'
     */
    variant?: 'paris' | 'neutral' | 'noir' | 'none' | Record<string, unknown>;

    /**
     * The track to use for the animation
     */
    track?: AnimationTrack;

    /**
     * Whether to automatically play the animation
     * @defaultValue false
     */
    autoPlay?: boolean;

    /**
     * A callback function for when the type of camera changes
     */
    onTypeChange?: (type: 'orbit' | 'fly') => void;

    /**
     * A callback function for when the asset progress changes
     */
    onAssetProgress?: (progress: number) => void;
};

type PosterComponentProps = {
    /**
     * The url of the poster image
     */
    poster?: string;
};

export type SplatViewerProps = SplatViewerComponentProps &
    PosterComponentProps & {
        /**
         * The className of the container
         */
        className?: string;

        /**
         * The children of the component
         */
        children?: React.ReactNode;
    };

const identity = (url: string) => url;

function resolveSplatSource(src: string | Record<string, unknown>): AssetSource {
    if (typeof src === 'object' && src !== null) {
        return {
            url: 'vfs://force-use-sogs-parser.json',
            contents: src,
            mapUrl: identity
        };
    }
    return src;
}

function AssetProgressBridge({
    source,
    onAssetProgress
}: {
    source: AssetSource;
    onAssetProgress?: (progress: number) => void;
}) {
    const status = useAssetStatus(source, 'gsplat');

    useEffect(() => {
        onAssetProgress?.(status.progress);
    }, [status.progress, onAssetProgress]);

    return null;
}

function SplatComponent({
    source,
    variant = 'neutral'
}: {
    source: AssetSource;
    variant?: SplatViewerComponentProps['variant'];
}) {
    const asset = useSplat(source);

    const { isInteracting } = useAssetViewer();
    const { isPlaying } = useTimeline();
    const app = useApp();

    // Hide the cursor when the timeline is playing and the user is not interacting
    useEffect(() => {
        if (app.graphicsDevice.canvas) {
            // eslint-disable-next-line react-hooks/immutability, react-compiler/react-compiler -- this effect synchronizes the engine canvas cursor
            app.graphicsDevice.canvas.style.cursor = isPlaying && !isInteracting ? 'none' : 'grab';
        }
    }, [isInteracting, app, isPlaying]);

    // Update cursor on mouse down/up
    useEffect(() => {
        const canvas = app.graphicsDevice.canvas;
        if (!canvas) return;

        const onMouseDown = () => {
            canvas.style.cursor = 'grabbing';
        };

        const onMouseUp = () => {
            canvas.style.cursor = isPlaying && !isInteracting ? 'none' : 'grab';
        };

        canvas.addEventListener('mousedown', onMouseDown);
        canvas.addEventListener('mouseup', onMouseUp);
        canvas.addEventListener('mouseleave', onMouseUp);

        return () => {
            canvas.removeEventListener('mousedown', onMouseDown);
            canvas.removeEventListener('mouseup', onMouseUp);
            canvas.removeEventListener('mouseleave', onMouseUp);
        };
    }, [app, isPlaying, isInteracting]);

    return (
        <>
            <SmartCamera fov={30} variant={variant} />
            <Entity rotation={[0, 0, 180]}>
                <GSplat asset={asset} />
            </Entity>
        </>
    );
}

function PosterComponent({ poster }: PosterComponentProps) {
    return <img src={poster} alt="poster" />;
}

/**
 * The SplatViewer is a component that displays a Gaussian Splat.
 */
export function SplatViewer({
    src,
    variant = 'neutral',
    poster,
    mode = 'orbit',
    defaultMode = 'orbit',
    onTypeChange,
    onAssetProgress: onAssetProgressProp,
    className,
    children
}: SplatViewerProps) {
    const [subscribe, notify] = useSubscribe<number>();
    const [app, setApp] = useState<PcAppBase | null>(null);
    const onAssetProgress = useCallback(
        (progress: number) => {
            notify(progress);
            onAssetProgressProp?.(progress);
        },
        [notify, onAssetProgressProp]
    );

    const assetSource = useMemo(() => resolveSplatSource(src), [src]);

    // Stream aggregate cache progress while SplatComponent is suspended behind AppBase's fallback
    useEffect(() => {
        if (!app) return;
        const cache = getAssetCache(app);
        return cache.subscribeProgress(() => {
            onAssetProgress(cache.getProgress());
        });
    }, [app, onAssetProgress]);

    const isControlled = !mode;
    const containerRef = useRef<HTMLDivElement>(null!);
    const [uncontrolledMode, setUncontrolledMode] = useState<CameraMode>(defaultMode);

    const setCameraMode = useCallback(
        (mode: CameraMode) => {
            if (!isControlled) setUncontrolledMode(mode);
            onTypeChange?.(mode);
        },
        [isControlled, onTypeChange]
    );

    const currentMode = isControlled ? mode : uncontrolledMode;

    return (
        <div ref={containerRef} className={cn('relative overflow-hidden', className)}>
            <AssetViewerProvider
                targetRef={containerRef}
                src={src}
                mode={currentMode}
                setMode={setCameraMode}
                subscribe={subscribe}
            >
                <AppBase
                    presets={splatPreset}
                    frameloop="demand"
                    graphicsDeviceOptions={{ antialias: false }}
                    fallback={poster ? <PosterComponent poster={poster} /> : undefined}
                    onReady={setApp}
                >
                    <AssetProgressBridge source={assetSource} onAssetProgress={onAssetProgress} />
                    <SplatComponent source={assetSource} variant={variant} />
                </AppBase>
                <TooltipProvider>{children}</TooltipProvider>
                <HelpDialog />
            </AssetViewerProvider>
        </div>
    );
}
