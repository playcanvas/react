import { Script as PcScript } from 'playcanvas';
import type * as pc from 'playcanvas';
import type { Ref } from 'react';
import { describe, expectTypeOf, it } from 'vitest';

import { AudioListener, Camera, Element, Entity, GSplat, Joint, Script, StandardMaterial } from '../index.ts';
import type { AssetInput, ColorInput, ComponentProps, Vec2Input, Vec3Input, Vec4Input } from '../index.ts';

class TypedMoveScript extends PcScript {
    speed = 1;
    direction!: pc.Vec3;
    tint!: pc.Color;
    onHit: (() => number) | null = null;
    onArrive?: (distance: number) => void;
    readonly readOnlyId = 'fixed';
    _internal = 0;

    initialize() {
        return undefined;
    }

    update(_dt: number) {
        return undefined;
    }

    moveBy(dx: number, dy: number) {
        return dx + dy;
    }
}

describe('Phase 2 strict TypeScript derivation (JSX + expectTypeOf)', () => {
    it('derives ComponentProps<K> directly from PlayCanvas 2.24 ComponentOptions<K> and ComponentMap[K]', () => {
        // Camera — derived from PlayCanvas 2.24 ComponentOptions<'camera'>
        expectTypeOf<ComponentProps<'camera'>['fov']>().toEqualTypeOf<number | undefined>();
        expectTypeOf<ColorInput>().toExtend<ComponentProps<'camera'>['clearColor']>();
        expectTypeOf<Vec4Input>().toExtend<ComponentProps<'camera'>['rect']>();
        expectTypeOf<ComponentProps<'camera'>['ref']>().toEqualTypeOf<Ref<pc.CameraComponent> | undefined>();

        // Element — derived from ComponentOptions<'element'> + narrowed type/asset overrides
        expectTypeOf<ComponentProps<'element'>['type']>().toEqualTypeOf<'group' | 'image' | 'text' | undefined>();
        expectTypeOf<Vec4Input>().toExtend<ComponentProps<'element'>['anchor']>();
        expectTypeOf<Vec2Input>().toExtend<ComponentProps<'element'>['pivot']>();
        expectTypeOf<ComponentProps<'element'>['fontAsset']>().toEqualTypeOf<AssetInput | undefined>();
        expectTypeOf<ComponentProps<'element'>['ref']>().toEqualTypeOf<Ref<pc.ElementComponent> | undefined>();

        // GSplat — derived from PlayCanvas 2.24 ComponentOptions<'gsplat'>
        expectTypeOf<ComponentProps<'gsplat'>['unified']>().toEqualTypeOf<boolean | undefined>();
        expectTypeOf<ComponentProps<'gsplat'>['asset']>().toEqualTypeOf<AssetInput | undefined>();
        expectTypeOf<ComponentProps<'gsplat'>['ref']>().toEqualTypeOf<Ref<pc.GSplatComponent> | undefined>();

        // Joint — derived from PlayCanvas 2.24 ComponentOptions<'joint'>
        expectTypeOf<Vec3Input>().toExtend<ComponentProps<'joint'>['linearStiffness']>();
        expectTypeOf<ComponentProps<'joint'>['ref']>().toEqualTypeOf<Ref<pc.JointComponent> | undefined>();

        // Built-in JSX components
        const jsxElements = [
            <AudioListener key="al" enabled />,
            <Camera key="cam" fov={60} clearColor="#112233" rect={[0, 0, 1, 1]} />,
            <Element key="el" type="text" text="hi" anchor={[0, 0, 1, 1]} pivot={[0.5, 0.5]} />,
            <GSplat key="gs" unified />,
            <Joint key="j" enableCollision={false} linearStiffness={[1, 2, 3]} />,
            <Entity key="e" position={[1, 2, 3]} scale={2} />,
            <StandardMaterial key="m" diffuse="#ff0000" metalness={0.8} blendType={2} depthWrite={false} flatShading />
        ];
        expectTypeOf(jsxElements).not.toBeNever();
    });

    it('infers <Script<T>> props and ref from script={MyScript}, rejects typos, and allows untyped any scripts', () => {
        // Valid typed script usage with inferred callback ref and nullable/optional callback fields
        const ok = (
            <Script
                script={TypedMoveScript}
                speed={5}
                direction={[1, 0, 0]}
                tint="#00ff00"
                onHit={() => 42}
                onArrive={(d) => {
                    expectTypeOf(d).toEqualTypeOf<number>();
                }}
                ref={(instance) => {
                    expectTypeOf(instance).toEqualTypeOf<TypedMoveScript | null>();
                }}
            />
        );
        expectTypeOf(ok).not.toBeNever();

        // Lifecycle methods MUST fail typecheck
        // @ts-expect-error lifecycle method must not be writable prop
        const badLifecycle = <Script script={TypedMoveScript} update={() => undefined} />;
        expectTypeOf(badLifecycle).not.toBeNever();

        // Typo MUST fail typecheck via NoInfer<T>
        // @ts-expect-error typo prop must be rejected by NoInfer<T>
        const badTypo = <Script script={TypedMoveScript} sped={5} />;
        expectTypeOf(badTypo).not.toBeNever();

        // Method prop MUST fail typecheck
        // @ts-expect-error method must not be writable prop
        const badMethod = <Script script={TypedMoveScript} moveBy={() => 0} />;
        expectTypeOf(badMethod).not.toBeNever();

        // Readonly prop MUST fail typecheck
        // @ts-expect-error readonly field must not be writable prop
        const badReadonly = <Script script={TypedMoveScript} readOnlyId="other" />;
        expectTypeOf(badReadonly).not.toBeNever();

        // Untyped ESM script (`any`) degrades cleanly to Record<string, unknown>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- simulating untyped .mjs script import
        const UntypedEsmScript: any = TypedMoveScript;
        const untypedOk = <Script script={UntypedEsmScript} enableFly={false} zoomRange={[1, 10]} />;
        expectTypeOf(untypedOk).not.toBeNever();
    });
});
