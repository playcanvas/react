import { ParentContext, useApp } from '@playcanvas/react/hooks';
import type { Entity as PcEntity, GraphNode, Material, MeshInstance, Quat, Vec3 } from 'playcanvas';
import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';

import { ModelContext } from './Model.tsx';
import { nodePointer } from './nodePointer.ts';
import type { Front, NodeHandlers } from './nodePointer.ts';

type Triple = [number, number, number];

/**
 * `material-overrides`: `name:X` picks every mesh instance of the node whose own material is
 * named `X`, `index:N` picks mesh instance `N` and wins over a name rule. Where the original
 * gives a `<pc-material>` id, this takes the material `useMaterial` returned.
 */
export type MaterialOverrides = Readonly<Record<string, Material>>;

export interface NodeProps extends NodeHandlers {
    /** The name of the node to bind, looked up in the `<Model>` (or `<Node>`) this is inside. A lookup, never a rename. */
    name: string;
    /** Which match to bind when several nodes share the name, 0-based in depth-first order. */
    index?: number;
    enabled?: boolean;
    position?: Triple;
    /** Euler angles in degrees. */
    rotation?: Triple;
    scale?: Triple;
    materialOverrides?: MaterialOverrides;
    /** The bound node, as `pc-node.entity`. Set when the node binds and cleared when it lets go. */
    ref?: Ref<PcEntity>;
    /** Components, scripts and entities to add to the bound node. */
    children?: ReactNode;
}

/** What one binding has displaced, so it can be put back. */
interface Binding {
    entity: PcEntity;
    /** False once the model has destroyed the node: nothing is left to put back. */
    alive: boolean;
    authored: { enabled?: boolean; position?: Vec3; rotation?: Quat; scale?: Vec3 };
    /** The values last written, so a render that changes nothing writes nothing. */
    applied: { enabled?: boolean; position?: string; rotation?: string; scale?: string; materials?: MaterialOverrides };
    /** Every mesh instance of the node's own render component with the material the GLB gave it. */
    baseline: { meshInstance: MeshInstance; material: Material | null; name: string | null }[] | null;
}

/** The `<Node>` a `<Node>` is written inside: it scopes the lookup and receives the pointer events that bubble. */
const NodeContext = createContext<{ entity: PcEntity; front: Front } | null>(null);

/**
 * The equivalent of `<pc-node>`: binds to a node inside the model a `<Model>` loaded and
 * overrides what the GLB authored.
 *
 *   <pc-model asset="car">
 *       <pc-node name="Plane" enabled="false"></pc-node>
 *       <pc-node name="Wheel"><pc-script>…</pc-script></pc-node>
 *   </pc-model>
 *
 *   <Model src={asset('models/shoe.glb')}>
 *       <Node name="Plane" enabled={false} />
 *       <Node name="Wheel"><Script script={…} /></Node>
 *   </Model>
 *
 * - `name` finds the node anywhere in the model, first match in depth-first order. A `<Node>`
 *   inside a `<Node>` searches that node's subtree. A name several nodes share needs `index`;
 *   without it nothing is bound, with a warning that lists the matches.
 * - `enabled`, `position`, `rotation`, `scale` and `materialOverrides` replace the authored
 *   value while they are set. Leave a prop out (or pass `undefined`) and the node is as the GLB
 *   made it; that is how the original's `removeAttribute` puts things back.
 * - Children attach to the bound node: `<Script>`, `<Collision>`, `<RigidBody>`, `<Entity>`.
 * - `ref` is the engine entity, the original's `pc-node.entity`.
 * - `onPointerEnter`, `onPointerLeave` and `onClick` are the element's pointer events
 *   (`nodePointer.ts`).
 *
 * The overrides and `ref` are in place by the time the `<Model>`'s `onReady` runs, so that is
 * where a page does what the original does after `await part.ready()`. The children mount in
 * the render that follows the binding.
 *
 * Not here, because no example uses them: `tags`, and the pointer events other than the three
 * above. `Gltf`, `Modify.Node` and `useEntity` in @playcanvas/react are the library's take on
 * this; STATUS.md ("Library gaps the ports found") says where they fell short.
 */
export function Node({
    name,
    index,
    enabled,
    position,
    rotation,
    scale,
    materialOverrides,
    onPointerEnter,
    onPointerLeave,
    onClick,
    ref,
    children
}: NodeProps) {
    const app = useApp();
    const model = useContext(ModelContext);
    const host = useContext(NodeContext);
    const [entity, setEntity] = useState<PcEntity | null>(null);
    const binding = useRef<Binding | null>(null);
    const latestRef = useRef(ref);
    const [front] = useState<Front>(() => ({ parent: null, handlers: {} }));

    // Every render, before the binding below: the handlers and the ref as they are now.
    const hostFront = host?.front ?? null;
    useLayoutEffect(() => {
        latestRef.current = ref;
        front.parent = hostFront;
        front.handlers = { onPointerEnter, onPointerLeave, onClick };
    });

    const hostEntity = host?.entity ?? null;
    useLayoutEffect(() => {
        if (!hostEntity && !model) {
            console.warn(`<Node name="${name}"> must be inside a <Model> - node not bound`);
            return;
        }
        const root = hostEntity ?? model!.content();
        const target = root && resolve(root, name, index);
        if (!target) return;

        const bound: Binding = { entity: target, alive: true, authored: {}, applied: {}, baseline: null };
        binding.current = bound;
        const destroyed = target.once('destroy', () => {
            bound.alive = false;
        });
        const pointer = nodePointer(app);
        pointer.add(target, front);
        assign(latestRef.current, target);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the node is only there to find once the model is instantiated, in an effect
        setEntity(target);

        return () => {
            destroyed.off();
            pointer.remove(target);
            if (bound.alive) apply(bound, {});
            binding.current = null;
            assign(latestRef.current, null);
            setEntity(null);
        };
    }, [app, model, hostEntity, front, name, index]);

    // After the binding above, and on every render: each override is written only when its value
    // has changed.
    useLayoutEffect(() => {
        const bound = binding.current;
        if (bound?.alive) apply(bound, { enabled, position, rotation, scale, materialOverrides }, name);
    });

    if (!entity) return null;
    return (
        <ParentContext.Provider value={entity}>
            <NodeContext.Provider value={{ entity, front }}>{children}</NodeContext.Provider>
        </ParentContext.Provider>
    );
}

function assign(ref: Ref<PcEntity> | undefined, value: PcEntity | null) {
    if (typeof ref === 'function') ref(value);
    else if (ref) ref.current = value;
}

/** `/`-separated, below the search root: what `pc-node.path` reports. */
function pathOf(node: GraphNode, root: GraphNode): string {
    const parts: string[] = [];
    for (let current: GraphNode | null = node; current && current !== root; current = current.parent)
        parts.unshift(current.name);
    return parts.join('/') || node.name;
}

function resolve(root: PcEntity, name: string, index: number | undefined): PcEntity | null {
    const matches = root.find((node: GraphNode) => node.name === name) as PcEntity[];
    if (matches.length === 0) {
        console.warn(`<Node name="${name}"> not found in the model`);
        return null;
    }
    if (index !== undefined) {
        if (!Number.isInteger(index) || index < 0)
            console.warn(`<Node name="${name}"> index ${index} is not a whole number from 0`);
        else if (index >= matches.length)
            console.warn(`<Node name="${name}"> index ${index} is out of range - ${matches.length} match(es)`);
        return matches[index] ?? null;
    }
    if (matches.length > 1) {
        // Binding a guess would act on the wrong node, silently.
        const candidates = matches.map((match, i) => `[${i}] ${pathOf(match, root)}`).join(', ');
        console.warn(`<Node name="${name}"> is ambiguous - specify index: ${candidates}`);
        return null;
    }
    return matches[0];
}

/**
 * Writes the overrides that changed since the last call. The first override of a property keeps
 * the authored value it displaces; an override that is gone puts that value back.
 */
function apply(
    bound: Binding,
    overrides: Pick<NodeProps, 'enabled' | 'position' | 'rotation' | 'scale' | 'materialOverrides'>,
    name = ''
) {
    const { entity, authored, applied } = bound;

    if (overrides.enabled !== undefined) {
        // The node's own flag. `entity.enabled` also answers for its ancestors, and reads false
        // until the model is in the scene, which it need not be yet.
        authored.enabled ??= (entity as unknown as { _enabled: boolean })._enabled;
        if (applied.enabled !== overrides.enabled) entity.enabled = applied.enabled = overrides.enabled;
    } else if (authored.enabled !== undefined) {
        entity.enabled = authored.enabled;
        delete authored.enabled;
        delete applied.enabled;
    }

    const position = overrides.position?.join(' ');
    if (overrides.position) {
        authored.position ??= entity.getLocalPosition().clone();
        if (applied.position !== position) entity.setLocalPosition(...overrides.position);
    } else if (authored.position) {
        entity.setLocalPosition(authored.position);
        delete authored.position;
    }
    applied.position = position;

    const rotation = overrides.rotation?.join(' ');
    if (overrides.rotation) {
        // Kept as a quaternion: it goes back exactly, where a round trip through Euler angles need not.
        authored.rotation ??= entity.getLocalRotation().clone();
        if (applied.rotation !== rotation) entity.setLocalEulerAngles(...overrides.rotation);
    } else if (authored.rotation) {
        entity.setLocalRotation(authored.rotation);
        delete authored.rotation;
    }
    applied.rotation = rotation;

    const scale = overrides.scale?.join(' ');
    if (overrides.scale) {
        authored.scale ??= entity.getLocalScale().clone();
        if (applied.scale !== scale) entity.setLocalScale(...overrides.scale);
    } else if (authored.scale) {
        entity.setLocalScale(authored.scale);
        delete authored.scale;
    }
    applied.scale = scale;

    if (!sameMaterials(applied.materials, overrides.materialOverrides)) {
        applied.materials = overrides.materialOverrides;
        applyMaterials(bound, overrides.materialOverrides, name);
    }
}

function sameMaterials(a: MaterialOverrides | undefined, b: MaterialOverrides | undefined): boolean {
    if (a === b) return true;
    const keys = Object.keys(a ?? {});
    return keys.length === Object.keys(b ?? {}).length && keys.every((key) => a![key] === b?.[key]);
}

/**
 * Recomputes every material assignment from the baseline: name rules write over it, index rules
 * over them. No rules puts the baseline back.
 */
function applyMaterials(bound: Binding, overrides: MaterialOverrides | undefined, name: string) {
    const label = `<Node name="${name}">`;
    const rules = Object.entries(overrides ?? {});
    if (rules.length === 0) {
        for (const { meshInstance, material } of bound.baseline ?? []) {
            if (meshInstance.material !== material) meshInstance.material = material as Material;
        }
        bound.baseline = null;
        return;
    }

    if (!bound.baseline) {
        const render = bound.entity.render;
        if (!render) {
            console.warn(`${label} is bound to a node without a render component - materialOverrides ignored`);
            return;
        }
        bound.baseline = render.meshInstances.map((meshInstance) => ({
            meshInstance,
            material: meshInstance.material ?? null,
            name: meshInstance.material?.name ?? null
        }));
    }
    const baseline = bound.baseline;
    const resolved = baseline.map((assignment) => assignment.material);

    for (const [selector, material] of rules) {
        if (!selector.startsWith('name:')) continue;
        const wanted = selector.slice('name:'.length);
        let matched = false;
        baseline.forEach((assignment, i) => {
            if (assignment.name === wanted) {
                resolved[i] = material;
                matched = true;
            }
        });
        if (!matched) console.warn(`${label} materialOverrides '${selector}' matches no assignment`);
    }
    for (const [selector, material] of rules) {
        if (selector.startsWith('name:')) continue;
        const i = selector.startsWith('index:') ? Number(selector.slice('index:'.length)) : NaN;
        if (!Number.isInteger(i) || i < 0 || i >= baseline.length) {
            console.warn(
                `${label} materialOverrides '${selector}' selects no assignment - ${baseline.length} assignment(s)`
            );
            continue;
        }
        resolved[i] = material;
    }

    baseline.forEach(({ meshInstance }, i) => {
        // The engine setter rebuilds shader state even for a redundant write.
        if (meshInstance.material !== resolved[i]) meshInstance.material = resolved[i] as Material;
    });
}
