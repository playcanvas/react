import type {
    AppBase,
    AppOptions,
    BatchManager,
    ComponentSystem,
    ElementInput,
    Lightmapper,
    ResourceHandler,
    SoundManager,
    XrManager
} from 'playcanvas';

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

export type ComponentSystemConstructor = new (app: AppBase) => ComponentSystem;

export type ResourceHandlerConstructor = new (app: AppBase) => ResourceHandler;

export interface Preset {
    readonly name?: string;
    readonly componentSystems?: readonly ComponentSystemConstructor[];
    /** Optional canonical sort ranks for systems in this preset (avoids central map pulling all 23 systems). */
    readonly systemRanks?: readonly (readonly [ComponentSystemConstructor, number])[];
    readonly resourceHandlers?: readonly ResourceHandlerConstructor[];
    readonly needsSoundManager?: boolean;
    readonly soundManagerFactory?: () => SoundManager;
    readonly needsElementInput?: boolean;
    readonly elementInputFactory?: (canvas: Element) => ElementInput;
    readonly xr?: typeof XrManager;
    readonly lightmapper?: typeof Lightmapper;
    readonly batcher?: typeof BatchManager;
    readonly configure?: (options: AppOptions, app: AppBase) => void;
}

export interface ComposedPreset {
    readonly componentSystems: ComponentSystemConstructor[];
    readonly resourceHandlers: ResourceHandlerConstructor[];
    readonly needsSoundManager: boolean;
    readonly needsElementInput: boolean;
    readonly soundManagerFactory?: () => SoundManager;
    readonly elementInputFactory?: (canvas: Element) => ElementInput;
    readonly xr?: typeof XrManager;
    readonly lightmapper?: typeof Lightmapper;
    readonly batcher?: typeof BatchManager;
    readonly configureCallbacks: ((options: AppOptions, app: AppBase) => void)[];
}
