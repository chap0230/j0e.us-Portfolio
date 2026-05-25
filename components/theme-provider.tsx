'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';

/**
 * ThemeProvider — minimal stub used by the root layout.
 *
 * Task 9.1 only wires this in so the layout compiles. Task 9.2 fully
 * implements theme persistence (localStorage), OS-preference fallback, and
 * the dark/light toggle UI per Requirements 1.6, 1.7, 1.8, 1.9, 1.10.
 */
export interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps): JSX.Element {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem
      storageKey="theme"
    >
      {children}
    </NextThemesProvider>
  );
}
