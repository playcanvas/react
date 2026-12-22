import { FiberProvider, useActivityBridge, useContextBridge, useFiber } from 'its-fine';
import type { Fiber } from 'its-fine';
import * as React from 'react';
import { StrictMode, createContext, useContext, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { FC, ReactNode } from 'react';

export type BridgeComponent = FC<{ children?: ReactNode }>;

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

function IdentityBridge({ children }: { children?: ReactNode }): ReactNode {
    return children;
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

/** Collects the contexts around `<Application>` for `useBridge()`. */
export function BridgeHost({ children }: { children?: ReactNode }): ReactNode {
    return (
        <FiberProvider>
            <AutoBridgeProvider>{children}</AutoBridgeProvider>
        </FiberProvider>
    );
}

/**
 * Returns a stable component that forwards the contexts, `<Activity>` and `<StrictMode>` around
 * `<Application>` into the PlayCanvas root. Must be called inside `<BridgeHost>`.
 */
export function useBridge(): BridgeComponent {
    return useContext(AutoBridgeContext) ?? IdentityBridge;
}
