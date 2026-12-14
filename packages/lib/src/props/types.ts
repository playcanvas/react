import type { HostNode } from '../reconciler/host-types.ts';

export type PropCoercion = 'color' | 'vec2' | 'vec3' | 'vec4' | 'quat' | 'mat4' | 'assetId';

export interface PropDescriptor {
    /** Lower priority runs first. Default is 50; `enabled` is 100. */
    priority?: number;
    coercion?: PropCoercion;
    /** Custom equality comparator (e.g. shallow plain-object equality for `ShaderMaterial.shaderDesc`) */
    equals?: (a: unknown, b: unknown) => boolean;
    /** Custom setter (for direct methods, tags diff, special ordering, etc.) */
    set?: (target: Record<string, unknown>, value: unknown, node: HostNode) => void;
    /** Custom resetter when prop transitions to undefined */
    reset?: (target: Record<string, unknown>, defaultValue: unknown, node: HostNode) => void;
    /** Custom default reader when target[key] getter is unsuitable (e.g. Entity.position) */
    getDefault?: (target: Record<string, unknown>) => unknown;
}

export interface TargetDescriptor {
    /** An atomic system receives all props in addComponent. Other systems only need their creation keys. */
    atomic?: boolean;
    creationDefaults?: Record<string, unknown>;
    /** Prop key whose change recreates engine sub-objects (e.g. Element.type) */
    subtypeKey?: string;
    /** Keys preserved across subtypeKey transitions */
    baseKeys?: ReadonlySet<string>;
    /** Optional batch wrapper for multi-prop updates (e.g. Collision recreatePhysicalShapes) */
    batchUpdate?: (target: Record<string, unknown>, fn: () => void) => void;
    props?: Record<string, PropDescriptor>;
}
