import { useEffect, useRef, useState } from 'react';
import type { MouseEvent } from 'react';

import type { Example } from '../examples.ts';

import { CloseIcon } from './icons.tsx';
import { pageUrl } from './routing.ts';

/** The QR code's cell size in pixels. The generator's quiet zone is four cells on each side. */
const CELL = 4;

interface Code {
    url: string;
    /** The picture, or null if the generator could not be loaded. */
    image: { src: string; size: number } | null;
}

/**
 * The generator is loaded on first use rather than with the page: the dialog
 * is a rarely used feature.
 */
async function generate(url: string): Promise<Code['image']> {
    const { default: qrcode } = await import('qrcode-generator');
    const qr = qrcode(0, 'L');
    qr.addData(url);
    qr.make();
    return { src: qr.createDataURL(CELL), size: (qr.getModuleCount() + 8) * CELL };
}

/** A QR code that opens an example's own page on a phone. Shown while it has an example. */
export function QrDialog({ example, onClose }: { example: Example | null; onClose: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [code, setCode] = useState<Code | null>(null);
    const url = example && pageUrl(example);

    useEffect(() => {
        if (!url) return;
        // The dialog opens at once, with a pending state until the code is made. It may be open
        // already, for another example: going back in history changes the example under it.
        if (!dialog.current?.open) dialog.current?.showModal();
        let current = true;
        generate(url).then(
            (image) => current && setCode({ url, image }),
            () => current && setCode({ url, image: null })
        );
        return () => {
            current = false;
        };
    }, [url]);

    // Close on backdrop click: a click outside the dialog's own rectangle can only be the
    // backdrop, which browsers report with the dialog itself as the target
    const onClick = (e: MouseEvent<HTMLDialogElement>) => {
        if (e.target !== e.currentTarget) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const inside =
            rect.top <= e.clientY && e.clientY <= rect.bottom && rect.left <= e.clientX && e.clientX <= rect.right;
        if (!inside) e.currentTarget.close();
    };

    const made = code?.url === url ? code : null;
    return (
        // The keyboard's way out of a modal dialog is Escape, which the browser handles
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
        <dialog className="qr-modal" aria-labelledby="qr-modal-title" onClick={onClick} onClose={onClose} ref={dialog}>
            <div className="qr-modal-content">
                <button
                    type="button"
                    className="qr-modal-close"
                    aria-label="Close"
                    onClick={() => dialog.current?.close()}
                >
                    <CloseIcon size={14} />
                </button>
                <h2 className="qr-modal-title" id="qr-modal-title">
                    {example?.name}
                </h2>
                <div className="qr-code">
                    {!made && 'Generating…'}
                    {made &&
                        !made.image &&
                        'Could not load the QR code generator. Check your connection and try again.'}
                    {made?.image && (
                        <img
                            src={made.image.src}
                            width={made.image.size}
                            height={made.image.size}
                            alt={`QR code linking to ${url}`}
                        />
                    )}
                </div>
                <p className="qr-modal-caption">Scan to view on mobile</p>
            </div>
        </dialog>
    );
}
