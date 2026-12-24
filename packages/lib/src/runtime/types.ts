export type FrameloopMode = 'always' | 'demand' | 'manual';

export type FramePhase = 'preUpdate' | 'update' | 'preRender' | 'postRender';

export type UpdateCallback = (dt: number) => void;

export interface SchedulerLike {
    readonly mode: FrameloopMode;
    invalidate: (frames?: number) => void;
    advance: (dt: number, shouldRender?: boolean) => void;
    setMode: (mode: FrameloopMode) => void;
    setVisible: (visible: boolean) => void;
    dispose: () => void;
}

export interface FrameSchedulerOptions {
    mode?: FrameloopMode;
    pauseWhenHidden?: boolean;
    /** Attach passive canvas input listeners to wake demand loop on interaction. Default: true if canvas supports addEventListener. */
    attachInputListeners?: boolean;
}

export interface DisposableResource {
    destroy: () => void;
}

export interface DeviceTrackerLike {
    track: (resource: DisposableResource) => () => void;
    flush: () => void;
    dispose: () => void;
    readonly size: number;
}
