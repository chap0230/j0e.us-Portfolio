import type { ReactNode } from 'react';

import type { LayoutId } from '../../src/types/index';

/**
 * Hand-crafted SVG mini-mockups for the layout picker in /admin/layouts/.
 *
 * Each thumbnail is a ~160×100 abstract diagram of the layout's
 * structure and palette — not a literal screenshot.  The goal is for
 * a glance at the grid to convey the differences in vibe (light vs
 * dark, single column vs grid, serif vs mono, etc.) so the admin can
 * narrow down to a few candidates before clicking "Preview live".
 *
 * Colors are hardcoded rather than referencing the data-layout CSS
 * tokens because the admin page might be served while a DIFFERENT
 * layout is active — we want every card to render in its own colors,
 * not the active layout's.
 */

const VIEWBOX = '0 0 160 100';

function modernSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fff" />
      <circle cx="32" cy="32" r="14" fill="#cbd5e1" />
      <rect x="56" y="22" width="80" height="6" rx="2" fill="#1e293b" />
      <rect x="56" y="34" width="60" height="4" rx="1" fill="#94a3b8" />
      <rect x="14" y="60" width="40" height="28" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="60" y="60" width="40" height="28" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="106" y="60" width="40" height="28" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />
    </svg>
  );
}

function minimalSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fff" />
      <rect x="36" y="24" width="60" height="8" rx="1" fill="#000" />
      <rect x="36" y="40" width="88" height="3" rx="1" fill="#444" />
      <rect x="36" y="48" width="80" height="3" rx="1" fill="#444" />
      <rect x="36" y="56" width="84" height="3" rx="1" fill="#444" />
      <rect x="36" y="72" width="40" height="3" rx="1" fill="#888" />
      <rect x="36" y="80" width="50" height="3" rx="1" fill="#888" />
    </svg>
  );
}

function monoSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#0a0e12" />
      <text x="10" y="22" fill="#3fb950" fontFamily="ui-monospace, monospace" fontSize="9">
        $ whoami
      </text>
      <text x="10" y="38" fill="#dce8dc" fontFamily="ui-monospace, monospace" fontSize="8">
        you@example.com
      </text>
      <text x="10" y="58" fill="#3fb950" fontFamily="ui-monospace, monospace" fontSize="9">
        $ ls projects/
      </text>
      <text x="10" y="74" fill="#aac3aa" fontFamily="ui-monospace, monospace" fontSize="7">
        drwxr-xr-x app/
      </text>
      <text x="10" y="86" fill="#aac3aa" fontFamily="ui-monospace, monospace" fontSize="7">
        drwxr-xr-x infra/
      </text>
    </svg>
  );
}

function magazineSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fcf8f0" />
      <text
        x="80"
        y="28"
        textAnchor="middle"
        fill="#16100a"
        fontFamily="Georgia, serif"
        fontSize="14"
        fontWeight="700"
      >
        YOUR NAME
      </text>
      <line x1="20" y1="36" x2="140" y2="36" stroke="#821a1a" strokeWidth="1" />
      <rect x="14" y="44" width="60" height="44" rx="0" fill="#e0d6c3" />
      <rect x="80" y="44" width="66" height="3" rx="0" fill="#3a2c1e" />
      <rect x="80" y="52" width="62" height="3" rx="0" fill="#3a2c1e" />
      <rect x="80" y="60" width="64" height="3" rx="0" fill="#3a2c1e" />
      <rect x="80" y="68" width="58" height="3" rx="0" fill="#3a2c1e" />
      <rect x="80" y="80" width="40" height="3" rx="0" fill="#821a1a" />
    </svg>
  );
}

function brutalistSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fff" />
      <text
        x="10"
        y="36"
        fill="#000"
        fontFamily="'Space Grotesk', sans-serif"
        fontSize="22"
        fontWeight="900"
      >
        YOUR
      </text>
      <text
        x="10"
        y="62"
        fill="#000"
        fontFamily="'Space Grotesk', sans-serif"
        fontSize="22"
        fontWeight="900"
      >
        NAME
      </text>
      <rect x="10" y="72" width="60" height="14" fill="#ffdc00" stroke="#000" strokeWidth="2" />
      <rect x="74" y="72" width="40" height="14" fill="none" stroke="#000" strokeWidth="2" />
      <rect x="118" y="72" width="32" height="14" fill="none" stroke="#000" strokeWidth="2" />
    </svg>
  );
}

function softSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fcf6ee" />
      <rect x="12" y="14" width="136" height="72" rx="12" fill="#fffcf7" stroke="#dcc8af" strokeWidth="1" />
      <circle cx="38" cy="40" r="14" fill="#be5032" />
      <rect x="58" y="30" width="70" height="5" rx="2" fill="#3c281c" />
      <rect x="58" y="42" width="56" height="4" rx="2" fill="#785a41" />
      <rect x="20" y="66" width="34" height="14" rx="7" fill="#f5ebde" />
      <rect x="60" y="66" width="34" height="14" rx="7" fill="#f5ebde" />
      <rect x="100" y="66" width="34" height="14" rx="7" fill="#f5ebde" />
    </svg>
  );
}

function cyberSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#080c1c" />
      <g stroke="#1e3a6a" strokeWidth="0.5">
        <line x1="0" y1="20" x2="160" y2="20" />
        <line x1="0" y1="40" x2="160" y2="40" />
        <line x1="0" y1="60" x2="160" y2="60" />
        <line x1="0" y1="80" x2="160" y2="80" />
        <line x1="32" y1="0" x2="32" y2="100" />
        <line x1="64" y1="0" x2="64" y2="100" />
        <line x1="96" y1="0" x2="96" y2="100" />
        <line x1="128" y1="0" x2="128" y2="100" />
      </g>
      <text
        x="80"
        y="46"
        textAnchor="middle"
        fill="#00e6ff"
        fontFamily="ui-monospace, monospace"
        fontSize="14"
        fontWeight="700"
      >
        YOU.SYS
      </text>
      <rect x="14" y="60" width="40" height="26" fill="none" stroke="#ff00c8" strokeWidth="1" />
      <rect x="60" y="60" width="40" height="26" fill="none" stroke="#00e6ff" strokeWidth="1" />
      <rect x="106" y="60" width="40" height="26" fill="none" stroke="#ff00c8" strokeWidth="1" />
    </svg>
  );
}

function notebookSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#faf6ea" />
      <g stroke="#dcc8a5" strokeWidth="0.5">
        <line x1="0" y1="20" x2="160" y2="20" />
        <line x1="0" y1="32" x2="160" y2="32" />
        <line x1="0" y1="44" x2="160" y2="44" />
        <line x1="0" y1="56" x2="160" y2="56" />
        <line x1="0" y1="68" x2="160" y2="68" />
        <line x1="0" y1="80" x2="160" y2="80" />
      </g>
      <line x1="22" y1="0" x2="22" y2="100" stroke="#e3a6a6" strokeWidth="0.7" />
      <text
        x="32"
        y="30"
        fill="#16110c"
        fontFamily="'Patrick Hand', cursive"
        fontSize="14"
      >
        Your Name
      </text>
      <text x="32" y="54" fill="#16110c" fontFamily="'Patrick Hand', cursive" fontSize="10">
        ☐ ship layout switcher
      </text>
      <text x="32" y="66" fill="#16110c" fontFamily="'Patrick Hand', cursive" fontSize="10">
        ☑ migrate site profile
      </text>
      <text x="32" y="78" fill="#16110c" fontFamily="'Patrick Hand', cursive" fontSize="10">
        ☐ write more posts
      </text>
    </svg>
  );
}

function gridSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#f8fafc" />
      <rect x="8" y="8" width="52" height="40" rx="3" fill="#0ea5e9" />
      <rect x="64" y="8" width="88" height="18" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="64" y="30" width="42" height="18" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="110" y="30" width="42" height="18" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="8" y="52" width="40" height="40" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="52" y="52" width="56" height="40" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
      <rect x="112" y="52" width="40" height="40" rx="3" fill="#fff" stroke="#cbd5e1" strokeWidth="1" />
    </svg>
  );
}

function letterSvg(): JSX.Element {
  return (
    <svg viewBox={VIEWBOX} className="h-full w-full">
      <rect width="160" height="100" fill="#fbf7ed" />
      <text
        x="10"
        y="18"
        fill="#28201c"
        fontFamily="'IBM Plex Mono', ui-monospace, monospace"
        fontSize="6"
      >
        you@example.com
      </text>
      <text
        x="10"
        y="26"
        fill="#28201c"
        fontFamily="'IBM Plex Mono', ui-monospace, monospace"
        fontSize="6"
      >
        2026-05-21
      </text>
      <text
        x="10"
        y="46"
        fill="#28201c"
        fontFamily="'IBM Plex Serif', Georgia, serif"
        fontSize="10"
        fontStyle="italic"
      >
        Dear visitor,
      </text>
      <rect x="10" y="54" width="140" height="3" rx="1" fill="#28201c" />
      <rect x="10" y="62" width="140" height="3" rx="1" fill="#28201c" />
      <rect x="10" y="70" width="120" height="3" rx="1" fill="#28201c" />
      <rect x="10" y="78" width="80" height="3" rx="1" fill="#28201c" />
      <text
        x="10"
        y="94"
        fill="#28201c"
        fontFamily="'IBM Plex Serif', Georgia, serif"
        fontSize="8"
        fontStyle="italic"
      >
        — You
      </text>
    </svg>
  );
}

export const LAYOUT_THUMBNAILS: Record<LayoutId, () => ReactNode> = {
  modern: modernSvg,
  minimal: minimalSvg,
  mono: monoSvg,
  magazine: magazineSvg,
  brutalist: brutalistSvg,
  soft: softSvg,
  cyber: cyberSvg,
  notebook: notebookSvg,
  grid: gridSvg,
  letter: letterSvg,
};
