import type { Config } from 'tailwindcss';
import typography from '@tailwindcss/typography';

/**
 * Tailwind CSS configuration.
 *
 * - `darkMode: 'class'` lets `next-themes` toggle dark mode by adding/removing
 *   the `dark` class on the <html> element (Requirements 1.6, 1.7, 1.8, 1.9).
 * - `content` covers the Next.js `app/` and `components/` folders for the
 *   frontend, plus the shared `src/` lib so any classNames used there get
 *   picked up.
 * - `screens.md` is bumped from Tailwind's default 768px to 769px so that
 *   layout utilities prefixed with `md:` only activate **above** 768px.
 *   Requirement 1.5 mandates a single-column layout on viewport widths of
 *   768px or less; with the default `md` (min-width: 768px) the column-switch
 *   would fire at exactly 768px and violate the spec at the boundary. The
 *   other breakpoints retain their defaults (`sm: 640px`, `lg: 1024px`,
 *   `xl: 1280px`, `2xl: 1536px`) and are still safe for non-layout utilities
 *   like typography sizing.
 *
 * Theme color tokens (Requirements 1.6, 13.4)
 * -------------------------------------------
 * The semantic color names exported via `theme.extend.colors` resolve to CSS
 * custom properties defined in `app/globals.css` (`:root` for light, `.dark`
 * for dark). Each token stores its value as a space-separated RGB channel
 * triplet so the `<alpha-value>` placeholder enables Tailwind's opacity
 * modifier syntax (e.g. `bg-bg/80`, `text-fg-muted/50`).
 *
 * Contrast measurements have been verified against WCAG 2.1 AA:
 *
 *   ┌──────────────────────┬──────────────────────────┬───────────┬────────┐
 *   │ Pair (light mode)    │ Hex pair                 │ Ratio     │ AA?    │
 *   ├──────────────────────┼──────────────────────────┼───────────┼────────┤
 *   │ fg on bg             │ #0F172A on #FFFFFF       │ 17.85 : 1 │ AAA    │
 *   │ fg-strong on bg      │ #334155 on #FFFFFF       │ 10.35 : 1 │ AAA    │
 *   │ fg-muted on bg       │ #475569 on #FFFFFF       │  7.58 : 1 │ AAA    │
 *   │ fg-subtle on bg      │ #64748B on #FFFFFF       │  4.76 : 1 │ AA     │
 *   │ accent-fg on accent  │ #FFFFFF on #0F172A       │ 17.85 : 1 │ AAA    │
 *   │ ring vs bg (3:1 min) │ #64748B on #FFFFFF       │  4.76 : 1 │ ✓ ≥3:1 │
 *   ├──────────────────────┼──────────────────────────┼───────────┼────────┤
 *   │ Pair (dark mode)     │ Hex pair                 │ Ratio     │ AA?    │
 *   ├──────────────────────┼──────────────────────────┼───────────┼────────┤
 *   │ fg on bg             │ #F8FAFC on #0F172A       │ 17.06 : 1 │ AAA    │
 *   │ fg-strong on bg      │ #F1F5F9 on #0F172A       │ 16.30 : 1 │ AAA    │
 *   │ fg-muted on bg       │ #CBD5E1 on #0F172A       │ 12.02 : 1 │ AAA    │
 *   │ fg-subtle on bg      │ #94A3B8 on #0F172A       │  6.96 : 1 │ AAA    │
 *   │ accent-fg on accent  │ #0F172A on #FFFFFF       │ 17.85 : 1 │ AAA    │
 *   │ ring vs bg (3:1 min) │ #CBD5E1 on #0F172A       │ 12.02 : 1 │ ✓ ≥3:1 │
 *   └──────────────────────┴──────────────────────────┴───────────┴────────┘
 *
 * Every text-on-background pair clears 4.5 : 1 (WCAG AA for normal text);
 * the most-muted pair (`fg-subtle`) clears 4.76 : 1 in light and 6.96 : 1 in
 * dark, well above the 3 : 1 floor for large text. Decorative borders are
 * exempt from contrast rules under WCAG 1.4.11.
 *
 * Ratios computed with the WCAG relative-luminance formula
 * (https://www.w3.org/WAI/GL/wiki/Contrast_ratio) over the sRGB hex values
 * above. Re-verify with a tool such as `npm run audit:contrast` or
 * https://webaim.org/resources/contrastchecker/ if these tokens are edited.
 */

const tokenColor = (variable: string): string =>
  `rgb(var(${variable}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    screens: {
      sm: '640px',
      md: '769px',
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
    },
    extend: {
      // Long-form prose (rendered Markdown body of every blog post)
      // is styled by `@tailwindcss/typography` via the `prose` class.
      // We override a handful of the defaults to make the post body
      // *legible* and *scannable*:
      //
      //   - Heading top-margins are bumped well above the inline
      //     paragraph spacing so a new section visually separates
      //     itself from the previous one (the default ratio looked
      //     uniform, which is the complaint that drove this change).
      //   - Headings render a touch bolder/larger so they're visible
      //     without relying on the leading emoji glyph.
      //   - Thematic breaks (`---`) get a thicker, higher-contrast
      //     rule so they actually look like section dividers.
      //   - Body text and code use the site's slate token palette in
      //     both themes (`prose-slate` + `dark:prose-invert` handles
      //     most of this; we tighten code-block backgrounds to match).
      typography: ({ theme }: { theme: (path: string) => string }) => ({
        DEFAULT: {
          css: {
            // Generous breathing room around section breaks
            'h1, h2, h3, h4': {
              fontWeight: '700',
              letterSpacing: '-0.01em',
              scrollMarginTop: '5rem',
            },
            h2: {
              marginTop: '3em',
              marginBottom: '0.8em',
              fontSize: '1.6em',
              paddingBottom: '0.3em',
              borderBottomWidth: '1px',
              borderBottomColor: theme('colors.slate.200'),
            },
            h3: {
              marginTop: '2.25em',
              marginBottom: '0.6em',
              fontSize: '1.25em',
            },
            h4: {
              marginTop: '1.75em',
              marginBottom: '0.5em',
              fontSize: '1.1em',
            },
            // Hairline thematic breaks read as decoration; bump them
            hr: {
              marginTop: '3.5em',
              marginBottom: '3.5em',
              borderTopWidth: '2px',
              borderTopColor: theme('colors.slate.300'),
            },
            // Slightly more vertical rhythm between paragraphs
            p: {
              lineHeight: '1.75',
              marginTop: '1.1em',
              marginBottom: '1.1em',
            },
            // Tighten list-item spacing so dense bullets don't gap out
            'li > p': {
              marginTop: '0.4em',
              marginBottom: '0.4em',
            },
            // Code: inline + block readability
            'code::before': { content: 'none' },
            'code::after': { content: 'none' },
            code: {
              backgroundColor: theme('colors.slate.100'),
              padding: '0.15em 0.35em',
              borderRadius: '0.25rem',
              fontWeight: '500',
              fontSize: '0.92em',
            },
            'pre code': {
              backgroundColor: 'transparent',
              padding: '0',
              fontSize: '0.92em',
            },
            pre: {
              backgroundColor: theme('colors.slate.900'),
              color: theme('colors.slate.100'),
              borderRadius: '0.5rem',
              padding: '1em 1.25em',
            },
            blockquote: {
              borderLeftWidth: '3px',
              borderLeftColor: theme('colors.slate.300'),
              fontStyle: 'normal',
              color: theme('colors.slate.700'),
            },
            'blockquote p::before': { content: 'none' },
            'blockquote p::after': { content: 'none' },
          },
        },
        // Dark-mode overrides so headings/rules don't disappear on the
        // dark slate background.  Activated by `dark:prose-invert`.
        invert: {
          css: {
            h2: {
              borderBottomColor: theme('colors.slate.800'),
            },
            hr: {
              borderTopColor: theme('colors.slate.700'),
            },
            code: {
              backgroundColor: theme('colors.slate.800'),
              color: theme('colors.slate.100'),
            },
            blockquote: {
              borderLeftColor: theme('colors.slate.700'),
              color: theme('colors.slate.300'),
            },
          },
        },
      }),
      colors: {
        bg: tokenColor('--color-bg'),
        surface: {
          DEFAULT: tokenColor('--color-surface'),
          muted: tokenColor('--color-surface-muted'),
        },
        border: {
          DEFAULT: tokenColor('--color-border'),
          strong: tokenColor('--color-border-strong'),
        },
        fg: {
          DEFAULT: tokenColor('--color-fg'),
          strong: tokenColor('--color-fg-strong'),
          muted: tokenColor('--color-fg-muted'),
          subtle: tokenColor('--color-fg-subtle'),
          inverse: tokenColor('--color-fg-inverse'),
        },
        accent: {
          DEFAULT: tokenColor('--color-accent'),
          fg: tokenColor('--color-accent-fg'),
        },
        ring: tokenColor('--color-ring'),
      },
    },
  },
  plugins: [typography],
};

export default config;
