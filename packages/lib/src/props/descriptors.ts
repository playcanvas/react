import { Asset } from 'playcanvas';
import type { Entity, Quat, SpriteComponent, Vec3 } from 'playcanvas';

import type { HostNode } from '../reconciler/host-types.ts';
import { workaroundRemoveSpriteClip } from '../runtime/playcanvas-workarounds.ts';

import { coerceAssetId, coerceValueFresh, isNumericArrayLike } from './math.ts';
import type { TargetDescriptor } from './types.ts';

function setEntityVector(method: 'setLocalPosition' | 'setLocalScale' | 'setLocalEulerAngles') {
    return (target: Record<string, unknown>, value: unknown): void => {
        const entity = target as unknown as Entity;
        if (method === 'setLocalScale' && typeof value === 'number') {
            entity.setLocalScale(value, value, value);
        } else if (isNumericArrayLike(value)) {
            if (value.length >= 3) entity[method](value[0], value[1], value[2]);
        } else if (value && typeof value === 'object') {
            const v = value as Vec3;
            entity[method](v.x, v.y, v.z);
        }
    };
}

function setEntityQuaternion(target: Record<string, unknown>, value: unknown): void {
    const entity = target as unknown as Entity;
    if (isNumericArrayLike(value)) {
        if (value.length >= 4) entity.setLocalRotation(value[0], value[1], value[2], value[3]);
    } else if (value && typeof value === 'object') {
        const q = value as Quat;
        entity.setLocalRotation(q.x, q.y, q.z, q.w);
    }
}

function getEntityTagsDefault(target: Record<string, unknown>): string[] {
    const entity = target as unknown as Entity;
    return entity.tags.list();
}

function setEntityTags(target: Record<string, unknown>, value: unknown): void {
    const entity = target as unknown as Entity;
    const nextList = Array.isArray(value)
        ? (value as string[])
        : typeof value === 'string' && value.length > 0
          ? [value]
          : [];
    const currentList = entity.tags.list();

    for (let i = 0; i < currentList.length; i++) {
        if (!nextList.includes(currentList[i])) {
            entity.tags.remove(currentList[i]);
        }
    }
    for (let i = 0; i < nextList.length; i++) {
        if (!entity.tags.has(nextList[i])) {
            entity.tags.add(nextList[i]);
        }
    }
}

function setGSplatUnified(target: Record<string, unknown>, value: unknown, node: HostNode): void {
    const next = Boolean(value);
    if (target.unified === next) return;
    if (node.mounted && Boolean(target.enabled)) {
        target.enabled = false;
        target.unified = next;
        if (!node.hiddenByActivity && node.userEnabled) {
            target.enabled = true;
        }
    } else {
        target.unified = next;
    }
}

function setCollisionType(target: Record<string, unknown>, value: unknown): void {
    target.type = value;
    if (
        value === 'mesh' &&
        target.renderAsset == null &&
        target.asset == null &&
        target.render == null &&
        target.model == null
    ) {
        const entity = target.entity as Entity | undefined;
        const renderAsset = entity?.render?.asset;
        if (renderAsset != null) {
            target.renderAsset = coerceAssetId(renderAsset);
        }
    }
}

function batchCollisionUpdate(target: Record<string, unknown>, fn: () => void): void {
    const comp = target as {
        _initialized?: boolean;
        data?: { initialized?: boolean };
        system?: { recreatePhysicalShapes?: (component: unknown) => void };
    };
    const hadPrivateInit = comp._initialized === true;
    const hadDataInit = comp.data?.initialized === true;

    if (hadPrivateInit) comp._initialized = false;
    if (hadDataInit && comp.data) comp.data.initialized = false;

    try {
        fn();
    } finally {
        if (hadPrivateInit) comp._initialized = true;
        if (hadDataInit && comp.data) comp.data.initialized = true;
        if (hadPrivateInit || hadDataInit) {
            comp.system?.recreatePhysicalShapes?.(comp);
        }
    }
}

function resetLightCookieScale(target: Record<string, unknown>, defaultValue: unknown): void {
    if (defaultValue == null) {
        // Guard against PlayCanvas throwing when setting cookieScale = null while cookieAngle !== 0.
        if (typeof target.cookieAngle === 'number' && target.cookieAngle !== 0) {
            target.cookieScale = coerceValueFresh([1, 1], 'vec2');
            return;
        }
        target.cookieScale = null;
        return;
    }
    target.cookieScale = coerceValueFresh(defaultValue, 'vec2');
}

function setRenderMaterialAssets(target: Record<string, unknown>, value: unknown): void {
    if (!Array.isArray(value)) {
        target.materialAssets = value;
        return;
    }
    const ids: unknown[] = [];
    for (let i = 0; i < value.length; i++) {
        const item = value[i];
        ids.push(item instanceof Asset ? item.id : item);
    }
    target.materialAssets = ids;
}

function getSpriteClipsDefault(target: Record<string, unknown>): Record<string, unknown> {
    const existing = (target as unknown as SpriteComponent).clips;
    return existing ? { ...existing } : {};
}

function setSpriteClips(target: Record<string, unknown>, value: unknown): void {
    const comp = target as unknown as SpriteComponent;
    const nextClips = (value && typeof value === 'object' ? value : {}) as Record<string, Record<string, unknown>>;
    const existing = comp.clips;

    if (existing) {
        const incomingNames = new Set<string>();
        for (const key of Object.keys(nextClips)) {
            const clip = nextClips[key];
            incomingNames.add(clip && typeof clip.name === 'string' ? clip.name : key);
        }
        for (const name of Object.keys(existing)) {
            if (!incomingNames.has(name)) {
                workaroundRemoveSpriteClip(comp, name);
            }
        }
    }

    target.clips = nextClips;
}

function shallowShaderDescEqual(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const recA = a as Record<string, unknown>;
    const recB = b as Record<string, unknown>;
    const keysA = Object.keys(recA);
    const keysB = Object.keys(recB);
    if (keysA.length !== keysB.length) return false;
    for (let i = 0; i < keysA.length; i++) {
        const k = keysA[i];
        if (!Object.hasOwn(recB, k)) return false;
        const va = recA[k];
        const vb = recB[k];
        if (va !== vb) {
            if (va && vb && typeof va === 'object' && typeof vb === 'object' && !Array.isArray(va)) {
                if (!shallowShaderDescEqual(va, vb)) return false;
            } else {
                return false;
            }
        }
    }
    return true;
}

const ELEMENT_BASE_KEYS: ReadonlySet<string> = new Set<string>([
    'enabled',
    'type',
    'anchor',
    'pivot',
    'margin',
    'left',
    'right',
    'top',
    'bottom',
    'width',
    'height',
    'calculatedWidth',
    'calculatedHeight',
    'drawOrder',
    'layers',
    'useInput',
    'fitMode',
    'batchGroupId'
]);

/**
 * Surgical descriptor table covering ONLY genuine PlayCanvas 2.24 ordering,
 * atomic-creation, subtype, assetId, and null-default quirks.
 * Standard math/color props on `StandardMaterial`, `Camera`, `Button`, `LayoutGroup`,
 * `Scene`, `Sky`, `Fog`, etc. are handled automatically by `applyUnknownProp`.
 */
const DESCRIPTORS: Record<string, TargetDescriptor> = {
    entity: {
        props: {
            name: { priority: 0 },
            position: {
                priority: 5,
                set: setEntityVector('setLocalPosition'),
                getDefault: (t) => (t as unknown as Entity).getLocalPosition()
            },
            scale: {
                priority: 5,
                set: setEntityVector('setLocalScale'),
                getDefault: (t) => (t as unknown as Entity).getLocalScale()
            },
            rotation: {
                priority: 5,
                set: setEntityVector('setLocalEulerAngles'),
                getDefault: (t) => (t as unknown as Entity).getLocalEulerAngles()
            },
            quaternion: {
                priority: 5,
                set: setEntityQuaternion,
                getDefault: (t) => (t as unknown as Entity).getLocalRotation()
            },
            tags: {
                priority: 10,
                set: setEntityTags,
                getDefault: getEntityTagsDefault
            }
        }
    },

    element: {
        creationDefaults: { type: 'group' },
        subtypeKey: 'type',
        baseKeys: ELEMENT_BASE_KEYS,
        props: {
            type: { priority: 0 },
            anchor: { priority: 1, coercion: 'vec4' },
            pivot: { priority: 2, coercion: 'vec2' },
            autoWidth: { priority: 3 },
            autoHeight: { priority: 3 },
            margin: { priority: 4, coercion: 'vec4' },
            left: { priority: 4 },
            right: { priority: 4 },
            top: { priority: 4 },
            bottom: { priority: 4 },
            width: { priority: 5 },
            height: { priority: 5 },
            fontSize: { priority: 6 },
            lineHeight: { priority: 7 },
            color: { priority: 10, coercion: 'color' },
            outlineColor: { priority: 10, coercion: 'color' },
            shadowColor: { priority: 10, coercion: 'color' },
            alignment: { priority: 10, coercion: 'vec2' },
            shadowOffset: { priority: 10, coercion: 'vec2' },
            rect: { priority: 10, coercion: 'vec4' },
            fontAsset: { priority: 10, coercion: 'assetId' },
            textureAsset: { priority: 10, coercion: 'assetId' },
            spriteAsset: { priority: 10, coercion: 'assetId' },
            materialAsset: { priority: 10, coercion: 'assetId' }
        }
    },

    collision: {
        atomic: true,
        batchUpdate: batchCollisionUpdate,
        props: {
            type: { priority: 0, set: setCollisionType },
            halfExtents: { priority: 5, coercion: 'vec3' },
            linearOffset: { priority: 5, coercion: 'vec3' },
            angularOffset: { priority: 5, coercion: 'quat' },
            asset: { priority: 5, coercion: 'assetId' },
            renderAsset: { priority: 5, coercion: 'assetId' }
        }
    },

    gsplat: {
        props: {
            unified: { priority: 0, set: setGSplatUnified },
            material: { priority: 5 },
            highQualitySH: { priority: 5 },
            castShadows: { priority: 5 },
            layers: { priority: 5 },
            asset: { priority: 10, coercion: 'assetId' },
            resource: { priority: 10 }
        }
    },

    screen: {
        props: {
            screenSpace: { priority: 0 },
            scaleMode: { priority: 1 },
            scaleBlend: { priority: 2 },
            referenceResolution: { priority: 2 },
            resolution: { priority: 2 }
        }
    },

    render: {
        props: {
            material: { priority: 0 },
            materialAssets: { priority: 0, set: setRenderMaterialAssets },
            type: { priority: 5 },
            asset: { priority: 5, coercion: 'assetId' },
            meshInstances: { priority: 5 }
        }
    },

    rigidbody: {
        props: {
            type: { priority: 0 }
        }
    },

    light: {
        creationDefaults: { type: 'directional' },
        props: {
            type: { priority: 0 },
            // cookieScale & cookieOffset default to null, so they need explicit vec2 coercion
            cookieScale: { priority: 5, coercion: 'vec2', reset: resetLightCookieScale },
            cookieOffset: { priority: 5, coercion: 'vec2' },
            cookieAsset: { priority: 5, coercion: 'assetId' },
            cookieAngle: { priority: 6 }
        }
    },

    joint: {
        props: {
            // Apply entityA/entityB AFTER all motion/limit/spring props (default priority 50)
            entityA: { priority: 60 },
            entityB: { priority: 60 }
        }
    },

    sprite: {
        props: {
            type: { priority: 0 },
            spriteAsset: { priority: 5, coercion: 'assetId' },
            clips: { priority: 6, set: setSpriteClips, getDefault: getSpriteClipsDefault }
        }
    },

    anim: {
        props: {
            rootBone: { priority: 0 },
            // Pass Asset | number | null directly so PlayCanvas auto-adds unregistered Asset instances
            stateGraphAsset: { priority: 5 },
            stateGraph: {
                priority: 5,
                set(target, value) {
                    const comp = target as {
                        loadStateGraph?: (graph: unknown) => void;
                        removeStateGraph?: () => void;
                    };
                    if (value != null && typeof comp.loadStateGraph === 'function') {
                        comp.loadStateGraph(value);
                    } else if (value == null && typeof comp.removeStateGraph === 'function') {
                        comp.removeStateGraph();
                    } else {
                        target.stateGraph = value;
                    }
                }
            }
        }
    },

    particlesystem: {
        atomic: true,
        props: {
            emitterExtents: { priority: 5, coercion: 'vec3' },
            emitterExtentsInner: { priority: 5, coercion: 'vec3' },
            particleNormal: { priority: 5, coercion: 'vec3' },
            wrapBounds: { priority: 5, coercion: 'vec3' },
            meshAsset: { priority: 5, coercion: 'assetId' },
            colorMapAsset: { priority: 5, coercion: 'assetId' },
            normalMapAsset: { priority: 5, coercion: 'assetId' },
            renderAsset: { priority: 5, coercion: 'assetId' }
        }
    },

    button: {
        props: {
            hoverSpriteAsset: { priority: 5, coercion: 'assetId' },
            pressedSpriteAsset: { priority: 5, coercion: 'assetId' },
            inactiveSpriteAsset: { priority: 5, coercion: 'assetId' }
        }
    },

    scrollview: {
        props: {
            viewportEntity: { priority: 60 },
            contentEntity: { priority: 60 },
            horizontalScrollbarEntity: { priority: 60 },
            verticalScrollbarEntity: { priority: 60 }
        }
    },

    sky: {
        props: {
            type: { priority: 0 }
        }
    },

    fog: {
        props: {
            type: { priority: 0 }
        }
    },

    shadermaterial: {
        props: {
            shaderDesc: { priority: 5, equals: shallowShaderDescEqual }
        }
    }
};

export function getDescriptor(key: string): TargetDescriptor | undefined {
    return Object.hasOwn(DESCRIPTORS, key) ? DESCRIPTORS[key] : undefined;
}
