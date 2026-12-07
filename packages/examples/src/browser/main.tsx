import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Browser } from './Browser.tsx';
import './browser.css';

// A page embeds an example with its controls by framing the browser at it, as in
// examples/#basic-shapes.html. Framed, the browser shows just that example under its title bar.
const embedded = window.self !== window.top;
document.documentElement.classList.toggle('embedded', embedded);

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <Browser embedded={embedded} />
    </StrictMode>
);
