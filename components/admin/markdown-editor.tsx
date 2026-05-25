'use client';

import { useEffect, useRef, useState } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import TurndownService from 'turndown';
import { gfm } from '@joplin/turndown-plugin-gfm';

import { renderMarkdown } from '../../src/lib/markdown';

/**
 * MarkdownEditor — CodeMirror 6 editor with a debounced live HTML preview.
 *
 * The editor occupies the left column and the rendered preview occupies the
 * right column on `lg` and wider viewports; the layout collapses to a
 * single stacked column below `lg`. Both panels are equal-height with
 * independent overflow so long content scrolls inside its panel rather
 * than stretching the page.
 *
 * The component is fully controlled — the parent owns the source string and
 * passes it in via `value`; every keystroke from CodeMirror flows through
 * `onChange`. To avoid an editor ↔ parent feedback loop on each keystroke,
 * we only push an external `value` change back into CodeMirror when the
 * incoming prop differs from what CodeMirror currently holds. This handles
 * three cases:
 *   - Parent resets the form (value goes from "draft text" → "")
 *   - Parent loads an existing post (value goes from "" → post body)
 *   - User types (value === editor doc → no dispatch, no loop)
 *
 * Live preview pipeline (Requirement 9.4):
 *   - Every change to `value` schedules a re-render of `renderMarkdown(value)`
 *     after a 250 ms idle window. The 250 ms debounce is well under the
 *     1 s ceiling spec'd by the requirement and keeps the preview responsive
 *     without re-parsing on every keystroke.
 *   - The cleanup function on `useEffect` cancels the pending timeout when
 *     a new keystroke arrives or the component unmounts, so we never have
 *     more than one render scheduled at a time.
 *
 * Hydration safety:
 *   - CodeMirror's `EditorView` mounts a contenteditable DOM tree and reads
 *     `window`/`document` synchronously, so initialisation must happen
 *     inside `useEffect` (client-only). The wrapper `<div ref={...} />` is
 *     emitted by SSR as an empty container — CodeMirror takes over after
 *     hydration and tears down on unmount.
 *
 * Requirements: 9.4
 */

const PREVIEW_DEBOUNCE_MS = 250;

/**
 * Single shared TurndownService instance.  Construction does
 * non-trivial regex compilation; reuse it across paste events instead
 * of building one per paste.  The GFM plugin adds rules for tables,
 * strikethrough, task lists, and highlighted code blocks.
 */
const turndown = new TurndownService({
  headingStyle: 'atx', // `# H1` rather than the setext underline form
  bulletListMarker: '-',
  codeBlockStyle: 'fenced', // ```lang fences rather than 4-space indent
  emDelimiter: '_',
});
turndown.use(gfm);

/**
 * Heuristic: clipboard `text/html` from a code-block-only source (VS
 * Code, GitHub's raw view, "Copy raw" buttons) usually wraps the body
 * in `<pre>`.  In that case the source is already markdown — turning
 * it through turndown would re-wrap it in ```` ``` ```` fences, which
 * is wrong.  Detect the wrapper and bail so CodeMirror's default
 * plain-text paste handles it.
 */
function isCodeBlockHtml(html: string): boolean {
  const stripped = html.replace(/^\s*(<meta[^>]*>\s*)?/i, '').trimStart();
  return /^<pre\b/i.test(stripped);
}

/**
 * Pre-clean clipboard HTML before handing it to turndown.  The big
 * offender here is Gmail, which dumps a wall of `<style>`, MSO
 * conditional comments, `<o:p>` tags, Gmail-specific classes,
 * inline styles, and `<div>` soup.  Turndown ignores most of that
 * but still emits noise (double blank lines, dangling
 * non-breaking spaces, etc.).  Stripping it up-front keeps the
 * resulting markdown clean.
 *
 * Same cleaner runs against Word / Google Docs / other rich-text
 * sources — the patterns we strip are universally junk for a
 * markdown editor.
 */
function cleanRichHtml(html: string): string {
  let cleaned = html;
  // Strip <style>...</style> blocks (Gmail, Outlook, GDocs inline).
  cleaned = cleaned.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  // Strip <script>...</script> just in case (defensive).
  cleaned = cleaned.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  // Strip MSO conditional comments `<!--[if ...]>...<![endif]-->`.
  cleaned = cleaned.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '');
  // Strip generic HTML comments.
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, '');
  // Strip Microsoft Office `<o:p>` paragraph wrappers.
  cleaned = cleaned.replace(/<\/?o:p\b[^>]*>/gi, '');
  // Strip <wbr> (zero-width word break) used by Gmail in long URLs.
  cleaned = cleaned.replace(/<wbr\s*\/?>/gi, '');
  // Strip Gmail's `<u></u>` artefacts (zero-width).
  cleaned = cleaned.replace(/<u><\/u>/gi, '');
  // Replace `&nbsp;` with a regular space — turndown would otherwise
  // round-trip them as literal `&nbsp;` entities in the markdown.
  cleaned = cleaned.replace(/&nbsp;/gi, ' ');
  return cleaned;
}

export interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /**
   * Optional editor min height. Defaults to a comfortable 24rem so a fresh
   * post does not collapse to a single line.
   */
  minHeight?: string;
  /**
   * Optional id of an external element that labels the editor. When
   * provided, the editor host uses `aria-labelledby` referencing the given
   * id instead of the built-in `aria-label="Markdown editor"`. Lets a
   * caller (e.g. {@link PostForm}) associate a visible "Body" label with
   * the editor for screen reader users.
   */
  ariaLabelledBy?: string;
}

export function MarkdownEditor({
  value,
  onChange,
  minHeight = '24rem',
  ariaLabelledBy,
}: MarkdownEditorProps): JSX.Element {
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);

  // Stash the latest `onChange` in a ref so the CodeMirror update listener
  // (which is created exactly once) always sees the freshest callback
  // without forcing a tear-down/re-init on every render.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const [previewHtml, setPreviewHtml] = useState<string>(() =>
    renderMarkdown(value),
  );

  // ---------------------------------------------------------------------
  // Editor lifecycle: mount on first client render, tear down on unmount.
  // ---------------------------------------------------------------------
  useEffect(() => {
    const host = editorHostRef.current;
    if (host == null) return;

    const startState = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown(),
        oneDark,
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const next = update.state.doc.toString();
            onChangeRef.current(next);
          }
        }),
        // Smart paste: when the clipboard carries `text/html` (a paste
        // from a rendered source — GitHub blob view, Notion, Google
        // Docs, another markdown editor's preview pane), convert it
        // back to markdown source with turndown before inserting.
        // Falls through to CodeMirror's default plain-text paste when
        // there's no HTML, or when the HTML looks like a raw code-
        // block copy (where text/plain is already markdown).
        EditorView.domEventHandlers({
          paste(event, view) {
            const data = event.clipboardData;
            if (!data) return false;
            const html = data.getData('text/html');
            if (!html || isCodeBlockHtml(html)) return false;
            let md: string;
            try {
              md = turndown.turndown(cleanRichHtml(html));
            } catch {
              return false; // any turndown crash → fall back to plain paste
            }
            if (!md) return false;
            // Collapse runs of 3+ blank lines that Gmail and friends
            // leave around — turndown emits them faithfully from the
            // source HTML, but markdown only needs one blank line for
            // a paragraph break.
            md = md.replace(/\n{3,}/g, '\n\n').trim();
            const sel = view.state.selection.main;
            view.dispatch({
              changes: { from: sel.from, to: sel.to, insert: md },
              selection: { anchor: sel.from + md.length },
              scrollIntoView: true,
            });
            event.preventDefault();
            return true;
          },
        }),
        EditorView.theme({
          '&': { height: '100%' },
          '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace' },
        }),
      ],
    });

    const view = new EditorView({ state: startState, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // We deliberately mount once. The `value` sync effect below pushes
    // external prop changes into the editor without re-creating it.
  }, []);

  // ---------------------------------------------------------------------
  // Sync external `value` changes into the editor without losing focus or
  // selection, and without echoing user keystrokes back through the same
  // path.
  // ---------------------------------------------------------------------
  useEffect(() => {
    const view = viewRef.current;
    if (view == null) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    });
  }, [value]);

  // ---------------------------------------------------------------------
  // Debounced preview render (Requirement 9.4).
  // ---------------------------------------------------------------------
  useEffect(() => {
    const handle = setTimeout(() => {
      setPreviewHtml(renderMarkdown(value));
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      clearTimeout(handle);
    };
  }, [value]);

  return (
    <div
      className="flex w-full flex-col gap-4 lg:flex-row"
      data-testid="markdown-editor"
    >
      <div
        className="min-w-0 flex-1 overflow-hidden rounded-md border border-slate-200 dark:border-slate-800"
        style={{ minHeight }}
      >
        <div
          ref={editorHostRef}
          className="h-full overflow-auto"
          style={{ minHeight }}
          aria-label={ariaLabelledBy ? undefined : 'Markdown editor'}
          aria-labelledby={ariaLabelledBy}
          role="textbox"
          aria-multiline="true"
        />
      </div>

      <div
        className="min-w-0 flex-1 overflow-auto rounded-md border border-slate-200 bg-white p-4 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-50"
        style={{ minHeight }}
        aria-live="polite"
        aria-label="Markdown preview"
      >
        <div
          className="prose prose-slate max-w-none dark:prose-invert"
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      </div>
    </div>
  );
}

export default MarkdownEditor;
