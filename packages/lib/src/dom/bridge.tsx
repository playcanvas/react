import { FiberProvider, useActivityBridge, useContextBridge, useFiber } from 'its-fine';
import type { Fiber } from 'its-fine';
import * as React from 'react';
import {
    StrictMode,
    createContext,
    createElement,
    use,
    useContext,
    useLayoutEffect,
    useMemo,
    useState,
    useSyncExternalStore
} from 'react';
import type { Context, FC, ReactNode } from 'react';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- React Context<T> is invariant in T
export type ContextBridgeOption = boolean | readonly Context<any>[];

export type BridgeComponent = FC<{ children?: ReactNode }>;

export interface BridgeHostProps {
    contexts?: ContextBridgeOption;
    children?: ReactNode;
}

export interface UseBridgeOptions {
    contexts?: ContextBridgeOption;
}

// React 19 TypeOfMode bitmasks: ConcurrentMode = 1 (always set on createRoot),
// StrictLegacyMode = 8, StrictEffectsMode = 16.
const STRICT_MODE_BITS = 8 | 16;

function detectStrictMode(fiber: Fiber | undefined): boolean {
    if (!fiber) {
        return false;
    }
    if (typeof fiber.mode === 'number' && (fiber.mode & STRICT_MODE_BITS) !== 0) {
        return true;
    }
    let cur: Fiber | null | undefined = fiber;
    while (cur) {
        if (cur.elementType === StrictMode || cur.type === StrictMode) {
            return true;
        }
        cur = cur.return as Fiber | null | undefined;
    }
    return false;
}

/**
 * Pass-through bridge used when `contexts={false}`. Zero context subscriptions, zero `its-fine`.
 */
export function IdentityBridge({ children }: { children?: ReactNode }): ReactNode {
    return children;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- heterogeneous context tuple
type ContextValueEntry = readonly [Context<any>, unknown];

const EMPTY_ENTRIES: readonly ContextValueEntry[] = Object.freeze([]);

interface ExplicitBridgeChannel {
    update: (next: readonly ContextValueEntry[]) => void;
    Bridge: BridgeComponent;
}

function entriesEqual(a: readonly ContextValueEntry[], b: readonly ContextValueEntry[]): boolean {
    if (a.length !== b.length) {
        return false;
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i][0] !== b[i][0] || !Object.is(a[i][1], b[i][1])) {
            return false;
        }
    }
    return true;
}

function createExplicitBridgeChannel(initial: readonly ContextValueEntry[]): ExplicitBridgeChannel {
    let snapshot: readonly ContextValueEntry[] = initial;
    const listeners = new Set<() => void>();

    const subscribe = (listener: () => void): (() => void) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    };

    const getSnapshot = (): readonly ContextValueEntry[] => snapshot;

    function ExplicitContextBridge({ children }: { children?: ReactNode }): ReactNode {
        const entries = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
        let acc: ReactNode = children;
        for (let i = entries.length - 1; i >= 0; i--) {
            const [Ctx, value] = entries[i];
            acc = createElement(Ctx.Provider, { value }, acc);
        }
        return acc;
    }

    return {
        update(next: readonly ContextValueEntry[]): void {
            if (entriesEqual(snapshot, next)) {
                return;
            }
            snapshot = next;
            listeners.forEach((listener) => {
                listener();
            });
        },
        Bridge: ExplicitContextBridge
    };
}

interface VersionNotifier {
    bump: () => void;
    subscribe: (listener: () => void) => () => void;
    getVersion: () => number;
}

function createVersionNotifier(): VersionNotifier {
    let version = 0;
    const listeners = new Set<() => void>();

    return {
        bump(): void {
            version += 1;
            listeners.forEach((listener) => {
                listener();
            });
        },
        subscribe(listener: () => void): () => void {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        getVersion(): number {
            return version;
        }
    };
}

const AutoBridgeContext = createContext<BridgeComponent | null>(null);
const strictBridges = new WeakSet<BridgeComponent>();

/**
 * Returns `true` when the bridged component detected an enclosing React `<StrictMode>`.
 */
export function isStrictBridge(bridge: BridgeComponent): boolean {
    return strictBridges.has(bridge);
}

function createAutoBridgeComponent(
    ActivityBridge: BridgeComponent,
    ContextBridge: BridgeComponent,
    isStrict: boolean,
    notifier: VersionNotifier
): BridgeComponent {
    function AutoBridge({ children: innerChildren }: { children?: ReactNode }): ReactNode {
        useSyncExternalStore(notifier.subscribe, notifier.getVersion, notifier.getVersion);
        const bridged = (
            <ActivityBridge>
                <ContextBridge>{innerChildren}</ContextBridge>
            </ActivityBridge>
        );
        return isStrict ? <StrictMode>{bridged}</StrictMode> : bridged;
    }
    if (isStrict) {
        strictBridges.add(AutoBridge);
    }
    return AutoBridge;
}

const HAS_REACT_ACTIVITY = typeof (React as { Activity?: unknown }).Activity !== 'undefined';

function AutoBridgeInner({
    ActivityBridge,
    children
}: {
    ActivityBridge: BridgeComponent;
    children?: ReactNode;
}): ReactNode {
    const fiber = useFiber();
    const ContextBridge = useContextBridge();
    const isStrict = useMemo(() => detectStrictMode(fiber), [fiber]);
    const [notifier] = useState(createVersionNotifier);

    // Push updated `its-fine` ContextMap values into the PlayCanvas reconciler root
    // whenever any bridged ancestor context re-renders this provider.
    useLayoutEffect(() => {
        notifier.bump();
    });

    const Bridge = useMemo<BridgeComponent>(
        () => createAutoBridgeComponent(ActivityBridge, ContextBridge, isStrict, notifier),
        [ActivityBridge, ContextBridge, isStrict, notifier]
    );

    return <AutoBridgeContext.Provider value={Bridge}>{children}</AutoBridgeContext.Provider>;
}

function AutoBridgeWithActivity({ children }: { children?: ReactNode }): ReactNode {
    const ActivityBridge = useActivityBridge();
    return <AutoBridgeInner ActivityBridge={ActivityBridge}>{children}</AutoBridgeInner>;
}

function AutoBridgeProvider({ children }: { children?: ReactNode }): ReactNode {
    if (HAS_REACT_ACTIVITY) {
        return <AutoBridgeWithActivity>{children}</AutoBridgeWithActivity>;
    }
    return <AutoBridgeInner ActivityBridge={IdentityBridge}>{children}</AutoBridgeInner>;
}

/**
 * Wraps children in `its-fine`'s `<FiberProvider>` and auto-bridge provider only when
 * auto-bridging (`contexts === true`). When `contexts === false` or an explicit `Context[]`
 * array is given, renders children directly with zero `its-fine` overhead.
 */
export function BridgeHost({ contexts = true, children }: BridgeHostProps): ReactNode {
    if (contexts === true) {
        return (
            <FiberProvider>
                <AutoBridgeProvider>{children}</AutoBridgeProvider>
            </FiberProvider>
        );
    }
    return children;
}

/**
 * Returns a stable bridge component that forwards outer React Contexts, `<Activity>`, and `<StrictMode>`
 * into the PlayCanvas reconciler root.
 *
 * - `contexts={false}`: returns `IdentityBridge` (zero bridging, zero `its-fine`).
 * - `contexts={[MyCtx]}`: forwards only those explicit contexts via pure public React `use()` (no `its-fine`).
 * - `contexts={true}` (default): consumes the `its-fine` auto-bridge provided by `<BridgeHost>`.
 */
export function useBridge({ contexts = true }: UseBridgeOptions = {}): BridgeComponent {
    const autoBridge = useContext(AutoBridgeContext);

    const isExplicit = Array.isArray(contexts);
    const explicitEntries: readonly ContextValueEntry[] = isExplicit
        ? contexts.map((ctx) => [ctx, use(ctx)] as const)
        : EMPTY_ENTRIES;

    const [channel] = useState(() => createExplicitBridgeChannel(explicitEntries));

    useLayoutEffect(() => {
        if (isExplicit) {
            channel.update(explicitEntries);
        }
    });

    if (contexts === false) {
        return IdentityBridge;
    }
    if (isExplicit) {
        return channel.Bridge;
    }
    return autoBridge ?? IdentityBridge;
}
