import type * as pc from 'playcanvas';

/**
 * Evaluates to `true` if `T` is `any`, otherwise `false`.
 * Guards mapped types so `any`-typed PlayCanvas fields (e.g. `SpriteComponent.material`,
 * `AnimComponent.stateGraph`) are preserved instead of stripped.
 */
export type IsAny<T> = 0 extends 1 & T ? true : false;

/**
 * Flattens intersections for clean IDE hover tooltips.
 */
export type Prettify<T> = { [K in keyof T]: T[K] } & {};

/**
 * Merges `Override` keys onto `Base`, replacing any overlapping keys cleanly.
 */
export type MergeOverride<Base, Override> = Omit<Base, keyof Override> & Override;

export type Vec2Input = pc.Vec2 | readonly [number, number];
export type Vec3Input = pc.Vec3 | readonly [number, number, number];
export type Vec4Input = pc.Vec4 | readonly [number, number, number, number];
export type QuatInput = pc.Quat | readonly [number, number, number, number];
export type Mat4Input = pc.Mat4 | readonly number[];
export type ColorInput =
    pc.Color | string | number | readonly [number, number, number] | readonly [number, number, number, number];
export type AssetInput = pc.Asset | number | null;
export type TextureInput = pc.Asset | pc.Texture | null;

/**
 * Distributive math/color input coercion for PlayCanvas property types.
 * Preserves `any`, `null`, `undefined`, and union members cleanly.
 */
export type ToPropInput<V> =
    IsAny<V> extends true
        ? V
        : V extends pc.Color
          ? ColorInput
          : V extends pc.Quat
            ? QuatInput
            : V extends pc.Vec4
              ? Vec4Input
              : V extends pc.Vec3
                ? Vec3Input
                : V extends pc.Vec2
                  ? Vec2Input
                  : V extends pc.Mat4
                    ? Mat4Input
                    : V;

/**
 * Extracts function/method keys from `T`.
 * Uses `(...args: any[]) => unknown` (never `unknown[]`) so parameterized methods
 * match accurately under `strictFunctionTypes: true`.
 */
export type MethodKeys<T> = {
    [K in keyof T]-?: IsAny<T[K]> extends true
        ? never
        : // eslint-disable-next-line @typescript-eslint/no-explicit-any -- contravariant parameter check under strictFunctionTypes
          NonNullable<T[K]> extends (...args: any[]) => unknown
          ? K
          : never;
}[keyof T];

type IfEquals<X, Y, A = X, B = never> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? A : B;

/**
 * Extracts writable (non-`readonly`) property keys from `T`.
 */
export type WritableKeys<T> = {
    // eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- mapped type required to strip readonly modifier
    [K in keyof T]-?: IfEquals<{ [Q in K]: T[K] }, { -readonly [Q in K]: T[K] }, K, never>;
}[keyof T];

/**
 * Extracts all public, writable, non-method, non-`_`-prefixed properties from a PlayCanvas
 * class (e.g. `Script`, `StandardMaterial`, `Scene`) and maps each through `ToPropInput`.
 */
export type PlayCanvasWritableProps<T, OmitKeys extends PropertyKey = never> = {
    [K in WritableKeys<T> as K extends MethodKeys<T> | OmitKeys | `_${string}` ? never : K]?: ToPropInput<T[K]>;
};

/**
 * Transforms PlayCanvas `ComponentOptions<K>` properties through `ToPropInput`,
 * accepting readonly tuples and color shorthands alongside PlayCanvas math objects.
 */
export type TransformOptions<T> = {
    [K in keyof T]?: ToPropInput<T[K]>;
};
