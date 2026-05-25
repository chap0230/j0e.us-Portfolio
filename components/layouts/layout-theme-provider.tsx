'use client';

import { useEffect, type ReactNode } from 'react';

import { useResolvedLayoutId } from './use-resolved-layout-id';

/**
 * Sitewide layout/theme provider.
 *
 * Reads the resolved layout id (either `?preview-layout=` override or
 * the saved profile choice) and writes it to
 * `document.documentElement.dataset.layout`.  The
 * `[data-layout="<id>"]` CSS blocks in `app/globals.css` then take
 * over the design tokens (colors, fonts, radius scale), repainting the
 * whole site without a route navigation or layout-component swap.
 *
 * Mounting this once in `app/layout.tsx` makes every public page
 * theme-aware.  Renders children unchanged.
 */
export function LayoutThemeProvider({ children }: { children: ReactNode }): JSX.Element {
  const layoutId = useResolvedLayoutId();

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.layout = layoutId;
    return () => {
      // Don't blow the attribute away on unmount — the provider lives
      // at the root and re-renders never unmount it during normal
      // navigation, but if it ever does (e.g. test teardown) leaving
      // the attribute alone is the right default.
    };
  }, [layoutId]);

  return <>{children}</>;
}
