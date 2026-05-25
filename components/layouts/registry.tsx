import type { ComponentType, ReactNode } from 'react';

import type { LayoutId } from '../../src/types/index';

import { BrutalistHomePage } from './brutalist/home';
import { CyberHomePage } from './cyber/home';
import { GridHomePage } from './grid/home';
import { LetterHomePage } from './letter/home';
import { MagazineHomePage } from './magazine/home';
import { MinimalHomePage } from './minimal/home';
import { ModernHomePage } from './modern/home';
import { MonoHomePage } from './mono/home';
import { NotebookHomePage } from './notebook/home';
import { SoftHomePage } from './soft/home';
import { LAYOUT_THUMBNAILS } from './thumbnails';

/**
 * Layout registry — every selectable sitewide layout the admin can
 * pick from `/admin/layouts/`.
 *
 * Each entry pairs a user-facing label and description, the SVG
 * mockup that shows up in the admin grid, and the `HomePage` component
 * the public site dispatches to.
 *
 * All ten layouts now ship as bespoke `HomePage` components — Phase 2
 * filled in the six (brutalist, soft, cyber, notebook, grid, letter)
 * that originally fell back to the modern composition.
 */

export interface LayoutDefinition {
  id: LayoutId;
  name: string;
  description: string;
  /** Hand-crafted SVG mini-mockup; rendered inside a fixed-size frame. */
  Thumbnail: () => ReactNode;
  /** Full homepage component dispatched from `app/page.tsx`. */
  HomePage: ComponentType;
  /** Phase status — `bespoke` = own composition; `themed-only` = modern composition + this theme. */
  status: 'bespoke' | 'themed-only';
}

export const LAYOUTS: Record<LayoutId, LayoutDefinition> = {
  modern: {
    id: 'modern',
    name: 'Modern',
    description: 'Clean, balanced, contemporary — centered hero with photo above project + writing grids.',
    Thumbnail: LAYOUT_THUMBNAILS.modern,
    HomePage: ModernHomePage,
    status: 'bespoke',
  },
  minimal: {
    id: 'minimal',
    name: 'Minimal',
    description: 'Single narrow column, serif body, no photo, lots of whitespace.',
    Thumbnail: LAYOUT_THUMBNAILS.minimal,
    HomePage: MinimalHomePage,
    status: 'bespoke',
  },
  mono: {
    id: 'mono',
    name: 'Mono Terminal',
    description: 'Dark engineer aesthetic — monospace everywhere, content as mock shell output.',
    Thumbnail: LAYOUT_THUMBNAILS.mono,
    HomePage: MonoHomePage,
    status: 'bespoke',
  },
  magazine: {
    id: 'magazine',
    name: 'Magazine',
    description: 'Editorial nameplate, serif headlines, two-column bio with sidebar.',
    Thumbnail: LAYOUT_THUMBNAILS.magazine,
    HomePage: MagazineHomePage,
    status: 'bespoke',
  },
  brutalist: {
    id: 'brutalist',
    name: 'Brutalist',
    description: 'Bold black on white, oversized geometric headlines, hard edges, yellow accents.',
    Thumbnail: LAYOUT_THUMBNAILS.brutalist,
    HomePage: BrutalistHomePage,
    status: 'bespoke',
  },
  soft: {
    id: 'soft',
    name: 'Soft',
    description: 'Warm terracotta + sand palette, rounded shapes, generous padding, Nunito sans.',
    Thumbnail: LAYOUT_THUMBNAILS.soft,
    HomePage: SoftHomePage,
    status: 'bespoke',
  },
  cyber: {
    id: 'cyber',
    name: 'Cyber',
    description: 'Deep navy + cyan/magenta neon accents, grid background, futuristic monospace.',
    Thumbnail: LAYOUT_THUMBNAILS.cyber,
    HomePage: CyberHomePage,
    status: 'bespoke',
  },
  notebook: {
    id: 'notebook',
    name: 'Notebook',
    description: 'Paper cream background with rule lines, handwritten Patrick Hand display font.',
    Thumbnail: LAYOUT_THUMBNAILS.notebook,
    HomePage: NotebookHomePage,
    status: 'bespoke',
  },
  grid: {
    id: 'grid',
    name: 'Bento Grid',
    description: 'Dashboard-style grid of tiles with varied sizes and saturated sky-blue accents.',
    Thumbnail: LAYOUT_THUMBNAILS.grid,
    HomePage: GridHomePage,
    status: 'bespoke',
  },
  letter: {
    id: 'letter',
    name: 'Letter',
    description: 'Typed correspondence — IBM Plex Serif, addressee block, signed off "— Joe".',
    Thumbnail: LAYOUT_THUMBNAILS.letter,
    HomePage: LetterHomePage,
    status: 'bespoke',
  },
};

export const LAYOUT_ORDER: readonly LayoutId[] = [
  'modern',
  'minimal',
  'mono',
  'magazine',
  'brutalist',
  'soft',
  'cyber',
  'notebook',
  'grid',
  'letter',
];
