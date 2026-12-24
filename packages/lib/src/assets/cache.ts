import { Asset, TEXTURETYPE_RGBE, TEXTURETYPE_RGBP } from 'playcanvas';
import type { AppBase } from 'playcanvas';

import { IS_DEV, warnOnce } from '../props/env.ts';
import { getContainerForApp } from '../reconciler/create-root.ts';

import { ensureDecodersForType } from './decoders.ts';
import type { DecoderConfig } from './decoders.ts';

export interface SogsDescriptor {
    url: string;
    contents?: unknown;
    mapUrl?: (url: string) => string;
    [key: string]: unknown;
}

export type AssetSource = string | SogsDescriptor;

export interface AssetStatus {
    readonly status: 'idle' | 'loading' | 'loaded' | 'error';
    readonly progress: number;
    readonly asset: Asset | null;
    readonly error: unknown;
}

export interface AssetOptions {
    file?: Record<string, unknown>;
    data?: Record<string, unknown>;
    options?: Record<string, unknown>;
    lazy?: boolean;
    encoding?: 'rgbe' | 'rgbp';
    decoders?: DecoderConfig;
}

export interface AssetEntry {
    readonly key: string;
    /** Unique to this entry, unlike `key`, which a later entry for the same file reuses. */
    readonly id: number;
    readonly asset: Asset;
    readonly promise: Promise<Asset>;
    readonly getStatus: () => AssetStatus;
    readonly subscribe: (listener: () => void) => () => void;
}

type AssetArgs = ConstructorParameters<typeof Asset>;

/** How long an asset stays loaded after the last component using it unmounts. */
const RELEASED_MS = 5_000;
/** The same for an asset that loaded, but that no component has mounted with yet. */
const UNCLAIMED_MS = 60_000;
/** How long a failure is remembered once rendered. React can take 300 ms to show it in an error boundary. */
const FAILURE_SHOWN_MS = 1_000;

const IDLE: AssetStatus = { status: 'idle', progress: 0, asset: null, error: null };

interface CacheRecord extends AssetEntry {
    readonly type: string;
    /** What it was first asked for with, to warn about a second set of options. Empty in production. */
    readonly options: string;
    readonly create: () => Asset;
    asset: Asset;
    promise: Promise<Asset>;
    resolve: (asset: Asset) => void;
    reject: (error: Error) => void;
    status: AssetStatus;
    /** Mounted components using the asset. */
    leases: number;
    /** Never unloaded, as `preloadAsset()` asked for it. */
    pinned: boolean;
    /** Whether a render has asked for it, and so may be waiting for its promise. */
    awaited: boolean;
    /** Failed, and the failure has been shown: the next render that needs it loads it again. */
    retry: boolean;
    timer: ReturnType<typeof setTimeout> | undefined;
    detach: () => void;
    readonly listeners: Set<() => void>;
}

function stopTimer(record: CacheRecord): void {
    clearTimeout(record.timer);
    record.timer = undefined;
}

function toError(error: unknown, asset: Asset): Error {
    if (error instanceof Error) {
        return error;
    }
    return new Error(`Failed to load ${asset.type} "${asset.name}"${error ? `: ${String(error)}` : ''}`);
}

/** Adds the texture data that `encoding` stands for. */
function getAssetData(type: string, options: AssetOptions | undefined): Record<string, unknown> {
    if (type !== 'texture' || !options?.encoding) {
        return { ...options?.data };
    }
    return {
        type: options.encoding === 'rgbe' ? TEXTURETYPE_RGBE : TEXTURETYPE_RGBP,
        mipmaps: false,
        minfilter: 'nearest',
        magfilter: 'nearest',
        srgb: false,
        addressv: 'clamp',
        ...options.data
    };
}

function createAsset(src: AssetSource, type: string, options: AssetOptions | undefined): Asset {
    const { url, contents, mapUrl, ...extra } = typeof src === 'string' ? ({ url: src } as SogsDescriptor) : src;
    // The engine's types only allow an ArrayBuffer as `contents` and `crossOrigin` in the options, but its
    // parsers also take a Response or JSON, and `mapUrl`
    const asset = new Asset(
        url,
        type as AssetArgs[1],
        { url, ...(contents !== undefined && { contents }), ...options?.file } as AssetArgs[2],
        { ...extra, ...getAssetData(type, options) },
        { ...(mapUrl && { mapUrl }), ...options?.options } as AssetArgs[4]
    );
    asset.preload = false;
    return asset;
}

/** Leaves out functions, as an inline `mapUrl` is a new one on every render, and `contents`, which may be large. */
function describeOptions(src: AssetSource, type: string, options: AssetOptions | undefined): string {
    const {
        url: _url,
        contents: _contents,
        ...extra
    } = typeof src === 'string' ? ({ url: src } as SogsDescriptor) : src;
    return JSON.stringify([extra, getAssetData(type, options), options?.file, options?.options]);
}

/**
 * The assets of one app, shared by every component that asks for the same file.
 *
 * An asset is only ever unloaded some time after it is no longer used. It is never unloaded while it
 * loads, as a suspended component may be waiting for it: React does not say which ones are, since a
 * component that suspends before it mounts leaves no trace.
 */
export class AssetCache {
    private readonly _app: AppBase;
    private readonly _records = new Map<string, CacheRecord>();
    /** Files unloaded before anything mounted with them. If one is asked for again, it was being waited for. */
    private readonly _unclaimed = new Set<string>();
    private readonly _batch = new Set<CacheRecord>();
    private readonly _progressListeners = new Set<() => void>();
    private _progress = 1;
    private _nextId = 1;
    /** Set while a component renders, when React does not allow others to be told of a change. */
    private _rendering = false;
    private _destroyed = false;

    constructor(app: AppBase) {
        this._app = app;
        app.once('destroy', () => this.dispose());
    }

    /**
     * Returns the entry for a file, and starts to load it unless `options.lazy` is set. Meant to be called
     * while rendering. The engine keeps one resource per type and URL, so options only count the first time.
     *
     * @param retry - Whether to load a file again that failed before. Default: `true`.
     */
    acquire(src: AssetSource, type: string, options?: AssetOptions, retry = true): AssetEntry {
        this._rendering = true;
        try {
            const record = this._open(src, type, options);
            record.awaited = true;
            if (record.status.status !== 'error') {
                // About to be used, so not to be unloaded before it had time to mount
                stopTimer(record);
                if (record.status.status === 'loaded' && record.leases === 0) {
                    this._unloadAfter(record, UNCLAIMED_MS);
                }
            } else if (retry && record.retry) {
                this._reset(record);
            } else if (retry) {
                record.timer ??= setTimeout(() => {
                    record.retry = true;
                }, FAILURE_SHOWN_MS);
            }
            if (!options?.lazy && record.status.status === 'idle') {
                this._load(record, options?.decoders);
            }
            return record;
        } finally {
            this._rendering = false;
        }
    }

    /** Loads a file and keeps it for as long as the app lives. */
    preload(src: AssetSource, type: string, options?: AssetOptions): Promise<Asset> {
        const record = this._open(src, type, options);
        record.pinned = true;
        if (record.status.status === 'error') {
            this._reset(record);
        }
        if (record.status.status === 'idle') {
            this._load(record, options?.decoders);
        }
        return record.promise;
    }

    /** Marks an entry as used by a mounted component. Returns `false` if it has been unloaded. */
    retain(entry: AssetEntry): boolean {
        const record = this._records.get(entry.key);
        if (record !== entry) {
            return false;
        }
        record.leases++;
        this._unclaimed.delete(record.key);
        if (record.status.status !== 'error') {
            stopTimer(record);
        }
        return true;
    }

    /** Undoes one `retain()`. */
    release(entry: AssetEntry): void {
        const record = this._records.get(entry.key);
        if (record === entry && --record.leases === 0) {
            this._unloadAfter(record, RELEASED_MS);
        }
    }

    /** Progress of everything that is loading, from 0 to 1. It is 1 when nothing is. */
    getProgress(): number {
        return this._progress;
    }

    subscribeProgress(listener: () => void): () => void {
        this._progressListeners.add(listener);
        return () => {
            this._progressListeners.delete(listener);
        };
    }

    dispose(): void {
        this._destroyed = true;
        for (const record of this._records.values()) {
            stopTimer(record);
            record.detach();
            record.listeners.clear();
        }
        this._records.clear();
        this._progressListeners.clear();
        cacheByApp.delete(this._app);
    }

    private _open(src: AssetSource, type: string, options: AssetOptions | undefined): CacheRecord {
        const url = typeof src === 'string' ? src : src.url;
        const key = `${type}:${url}`;
        const existing = this._records.get(key);
        if (existing) {
            if (IS_DEV && describeOptions(src, type, options) !== existing.options) {
                warnOnce(
                    `asset-options:${key}`,
                    `[@playcanvas/react] "${url}" is loaded with two different sets of options. The engine keeps one ` +
                        `${type} per URL, so the first set is used for both. To load it twice, make the URLs differ, ` +
                        `for example with a query string.`
                );
            }
            return existing;
        }

        const listeners = new Set<() => void>();
        const record: CacheRecord = {
            key,
            id: this._nextId++,
            type,
            options: IS_DEV ? describeOptions(src, type, options) : '',
            create: () => createAsset(src, type, options),
            asset: null as unknown as Asset,
            promise: null as unknown as Promise<Asset>,
            resolve: () => undefined,
            reject: () => undefined,
            status: IDLE,
            leases: 0,
            pinned: false,
            awaited: false,
            retry: false,
            timer: undefined,
            detach: () => undefined,
            listeners,
            getStatus: () => record.status,
            subscribe: (listener) => {
                listeners.add(listener);
                return () => {
                    listeners.delete(listener);
                };
            }
        };
        this._reset(record);
        this._records.set(key, record);
        return record;
    }

    /** Gives a record a new asset that has not started to load. */
    private _reset(record: CacheRecord): void {
        record.detach();
        if (record.asset) {
            this._app.assets.remove(record.asset);
        }
        const asset = record.create();
        const onProgress = (received: number, total?: number): void => {
            const progress = total === undefined ? received : received / total;
            // Also when idle: a lazy asset can be loaded by something else, such as a script
            const pending = record.status.status === 'loading' || record.status.status === 'idle';
            if (pending && Number.isFinite(progress)) {
                const ratio = Math.max(0, Math.min(1, progress));
                this._setStatus(record, { status: 'loading', progress: ratio, asset: null, error: null });
            }
        };
        const onLoad = (): void => {
            record.resolve(asset);
            this._setStatus(record, { status: 'loaded', progress: 1, asset, error: null });
            if (record.leases === 0) {
                this._unloadAfter(record, UNCLAIMED_MS);
            }
        };
        const onError = (error: unknown): void => {
            this._fail(record, error);
        };
        asset.on('progress', onProgress);
        asset.on('load', onLoad);
        asset.on('error', onError);

        stopTimer(record);
        record.asset = asset;
        record.retry = false;
        record.promise = new Promise<Asset>((resolve, reject) => {
            record.resolve = resolve;
            record.reject = reject;
        });
        // It may only be watched through its status, so a failure is not an unhandled one
        record.promise.catch(() => undefined);
        record.detach = () => {
            asset.off('progress', onProgress);
            asset.off('load', onLoad);
            asset.off('error', onError);
        };
        this._app.assets.add(asset);
        this._setStatus(record, IDLE);
    }

    private _load(record: CacheRecord, decoders: DecoderConfig | undefined): void {
        this._setStatus(record, { status: 'loading', progress: 0, asset: null, error: null });
        try {
            ensureDecodersForType(record.type, decoders);
            this._app.assets.load(record.asset);
        } catch (error) {
            this._fail(record, error);
        }
    }

    private _fail(record: CacheRecord, cause: unknown): void {
        const error = toError(cause, record.asset);
        // If no component is about to show the failure, the first one that needs the file tries again
        record.retry = !record.awaited;
        record.reject(error);
        this._setStatus(record, { status: 'error', progress: record.status.progress, asset: null, error });
    }

    private _unloadAfter(record: CacheRecord, delay: number): void {
        stopTimer(record);
        if (this._destroyed || record.pinned || (delay === UNCLAIMED_MS && this._unclaimed.has(record.key))) {
            return;
        }
        record.timer = setTimeout(() => {
            if (record.leases > 0 || record.asset.loading) {
                return;
            }
            if (delay === UNCLAIMED_MS) {
                this._unclaimed.add(record.key);
            }
            this._records.delete(record.key);
            record.detach();
            // In this order, as unloading an asset only clears the engine's own cache while it is registered
            record.asset.unload();
            this._app.assets.remove(record.asset);
        }, delay);
    }

    private _setStatus(record: CacheRecord, status: AssetStatus): void {
        record.status = status;
        if (status.status === 'loading') {
            this._batch.add(record);
        }

        // Progress counts what already finished, until everything has
        let sum = 0;
        let loading = false;
        for (const { status: s } of this._batch) {
            loading ||= s.status === 'loading';
            sum += s.status === 'loading' ? s.progress : 1;
        }
        const progress = loading ? sum / this._batch.size : 1;
        if (!loading) {
            this._batch.clear();
        }
        const progressChanged = progress !== this._progress;
        this._progress = progress;

        const notify = (): void => {
            if (this._destroyed) {
                return;
            }
            Array.from(record.listeners).forEach((listener) => listener());
            if (progressChanged) {
                getContainerForApp(this._app)?.store?.setState({ loadingProgress: this._progress });
                Array.from(this._progressListeners).forEach((listener) => listener());
            }
        };
        if (this._rendering) {
            queueMicrotask(notify);
        } else {
            notify();
        }
    }
}

const cacheByApp = new WeakMap<AppBase, AssetCache>();

/** Returns the asset cache of an app. */
export function getAssetCache(app: AppBase): AssetCache {
    let cache = cacheByApp.get(app);
    if (!cache) {
        cache = new AssetCache(app);
        cacheByApp.set(app, cache);
    }
    return cache;
}

/** Loads an asset before anything renders with it, and keeps it loaded for as long as the app lives. */
export function preloadAsset(app: AppBase, src: AssetSource, type: string, options?: AssetOptions): Promise<Asset> {
    return getAssetCache(app).preload(src, type, options);
}
