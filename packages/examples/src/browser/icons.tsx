import type { ReactNode } from 'react';

/** The browser's line icons: 24-unit, stroked in the control's own color. */
function Icon({ size = 16, className, children }: { size?: number; className?: string; children: ReactNode }) {
    return (
        <svg
            className={className}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

export const SearchIcon = () => (
    <Icon size={14} className="search-icon">
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </Icon>
);

export const CloseIcon = ({ size = 12 }: { size?: number }) => (
    <Icon size={size}>
        <line x1="18" y1="6" x2="6" y2="18" />
        <line x1="6" y1="6" x2="18" y2="18" />
    </Icon>
);

export const PrevIcon = () => (
    <Icon>
        <polyline points="15 18 9 12 15 6" />
    </Icon>
);

export const NextIcon = () => (
    <Icon>
        <polyline points="9 18 15 12 9 6" />
    </Icon>
);

export const MoreIcon = () => (
    <Icon>
        <circle cx="5" cy="12" r="1" />
        <circle cx="12" cy="12" r="1" />
        <circle cx="19" cy="12" r="1" />
    </Icon>
);

export const SourceIcon = () => (
    <Icon>
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
    </Icon>
);

/** Four tiles: every example at once. */
export const GridIcon = () => (
    <Icon>
        <rect x="3" y="3" width="7" height="7" />
        <rect x="14" y="3" width="7" height="7" />
        <rect x="14" y="14" width="7" height="7" />
        <rect x="3" y="14" width="7" height="7" />
    </Icon>
);

/** Three finder squares and the data between them. */
export const QrIcon = () => (
    <Icon>
        <rect x="3" y="3" width="6" height="6" />
        <rect x="15" y="3" width="6" height="6" />
        <rect x="3" y="15" width="6" height="6" />
        <path d="M15 15h2v2h-2zM21 15v2M15 21h2M21 21v.01" />
    </Icon>
);

export const OpenIcon = () => (
    <Icon>
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
    </Icon>
);

export const FullscreenIcon = () => (
    <Icon>
        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
    </Icon>
);

/** Across to the other version: the Web Components page an example was ported from. */
export const OriginalIcon = () => (
    <Icon>
        <polyline points="8 3 4 7 8 11" />
        <line x1="4" y1="7" x2="20" y2="7" />
        <polyline points="16 21 20 17 16 13" />
        <line x1="20" y1="17" x2="4" y2="17" />
    </Icon>
);

export const CopyIcon = () => (
    <Icon size={14}>
        <rect x="9" y="9" width="12" height="12" rx="2" />
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Icon>
);

export const MenuIcon = () => (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" fill="currentColor" />
    </svg>
);

export const GitHubIcon = () => (
    <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true">
        <path
            fill="currentColor"
            d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"
        />
    </svg>
);
