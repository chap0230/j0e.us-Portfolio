// `@joplin/turndown-plugin-gfm` ships no types of its own.  This shim
// just exposes the named plugin exports so the markdown editor's
// turndown wiring stays type-safe.

declare module '@joplin/turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  export function gfm(turndownService: TurndownService): void;
  export function highlightedCodeBlock(turndownService: TurndownService): void;
  export function strikethrough(turndownService: TurndownService): void;
  export function tables(turndownService: TurndownService): void;
  export function taskListItems(turndownService: TurndownService): void;
}
