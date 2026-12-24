import type * as pc from 'playcanvas';
import type { Ref } from 'react';

import type { IsAny, PlayCanvasWritableProps } from './props.ts';

/**
 * Constructor type for PlayCanvas `Script` subclasses (both TypeScript classes and ESM `.mjs` scripts).
 */
export type ScriptConstructor<T extends pc.Script = pc.Script> = new (args: {
    app: pc.AppBase;
    entity: pc.Entity;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PlayCanvas ScriptInitializationArgs allows typed optional args (e.g. enabled?: boolean)
    [key: string]: any;
}) => T;

/**
 * Props for `<Script<T>>`. Infers `T` exclusively from `script={ScriptClass}` via `NoInfer<T>`,
 * rejecting typos on typed scripts while degrading gracefully to `Record<string, unknown>`
 * for untyped JS/ESM scripts (`any`).
 */
export type ScriptProps<T extends pc.Script = pc.Script> = {
    script: ScriptConstructor<T>;
    ref?: Ref<NoInfer<T>>;
    enabled?: boolean;
    /** Escape hatch for legacy or untyped JS script attributes */
    attributes?: Record<string, unknown>;
} & (IsAny<T> extends true
    ? Record<string, unknown>
    : PlayCanvasWritableProps<
          NoInfer<T>,
          | 'app'
          | 'entity'
          | 'attributes'
          | 'enabled'
          | 'initialize'
          | 'postInitialize'
          | 'update'
          | 'postUpdate'
          | 'swap'
      >);
