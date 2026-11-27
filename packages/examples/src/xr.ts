/**
 * How an example's page and the browser framing it agree on the ways into XR.
 * The page leaves an `exampleXr` on its window and fires `examplexr` on the
 * frame whenever what it offers changes; the browser's title bar shows a
 * button for each mode and enters it through `enter`, from inside the click.
 */
export type XrMode = 'AR' | 'VR';

export interface ExampleXr {
    /** The modes this device can enter right now. */
    available: XrMode[];
    enter: (mode: XrMode) => void;
}

/** The id of the browser's frame: how a page knows it is showing in it. */
export const FRAME_ID = 'example-frame';
export const XR_EVENT = 'examplexr';

declare global {
    interface Window {
        exampleXr?: ExampleXr;
    }
}
