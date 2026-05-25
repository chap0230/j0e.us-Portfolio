'use client';

import { useSearchParams } from 'next/navigation';

import { useSiteProfile } from '../../src/lib/use-site-profile';
import type { LayoutId } from '../../src/types/index';

const DEFAULT_LAYOUT_ID: LayoutId = 'modern';

const KNOWN_LAYOUT_IDS: ReadonlySet<LayoutId> = new Set<LayoutId>([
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
]);

/**
 * Resolves which layout id should render right now.
 *
 *   Precedence (highest wins):
 *     1. `?preview-layout=<id>` URL query — the admin's "Preview live"
 *        link uses this so an admin can preview a layout without
 *        committing the change.
 *     2. The saved `SiteProfile.layoutId` — what the admin last picked.
 *     3. Fallback to `'modern'` (the original visual design).
 *
 *   Unknown ids fall back to `'modern'` so a stale link or a typo never
 *   produces a missing theme.
 */
export function useResolvedLayoutId(): LayoutId {
  const params = useSearchParams();
  const previewParam = params?.get('preview-layout');
  if (previewParam && KNOWN_LAYOUT_IDS.has(previewParam as LayoutId)) {
    return previewParam as LayoutId;
  }
  const { profile } = useSiteProfile();
  const saved = profile?.layoutId;
  if (saved && KNOWN_LAYOUT_IDS.has(saved)) {
    return saved;
  }
  return DEFAULT_LAYOUT_ID;
}

export { DEFAULT_LAYOUT_ID, KNOWN_LAYOUT_IDS };
