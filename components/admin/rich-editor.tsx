'use client';

import {
  MDXEditor,
  type MDXEditorMethods,
  type MDXEditorProps,
  BoldItalicUnderlineToggles,
  BlockTypeSelect,
  CreateLink,
  InsertCodeBlock,
  InsertImage,
  InsertTable,
  InsertThematicBreak,
  ListsToggle,
  UndoRedo,
  codeBlockPlugin,
  codeMirrorPlugin,
  headingsPlugin,
  imagePlugin,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  tablePlugin,
  thematicBreakPlugin,
  toolbarPlugin,
} from '@mdxeditor/editor';
import '@mdxeditor/editor/style.css';
import { forwardRef } from 'react';

/**
 * RichEditor — MDX Editor wrapper, the WYSIWYG counterpart to
 * `MarkdownEditor` (CodeMirror source view).  Both editors operate on
 * the same markdown string via `value` / `onChange`, so toggling between
 * them in `PostBodyEditor` is a content-preserving switch.
 *
 * Plugin selection mirrors the markdown features the project already
 * supports end-to-end (renderMarkdown in src/lib/markdown.ts):
 *   - headings, lists, blockquote, thematic break
 *   - bold / italic / inline code (via BoldItalicUnderlineToggles —
 *     "underline" is exposed but stays unused in our markdown pipeline)
 *   - fenced code blocks with CodeMirror-powered syntax highlighting
 *   - links + link dialog
 *   - images (input expects a URL — there's no upload integration here
 *     yet; the existing presigned upload flow is admin-form-scoped)
 *   - tables
 *   - markdown shortcut hotkeys (typing `# ` → H1, `> ` → blockquote, etc.)
 *
 * Loaded only on the client (the parent uses `next/dynamic` with
 * ssr: false) — MDX Editor reaches into DOM-level APIs at module load
 * which break Node's static-export render.
 */

export interface RichEditorProps {
  value: string;
  onChange: (value: string) => void;
  minHeight?: string;
  ariaLabelledBy?: string;
}

const codeBlockLanguages: Record<string, string> = {
  js: 'JavaScript',
  ts: 'TypeScript',
  tsx: 'TypeScript (JSX)',
  jsx: 'JavaScript (JSX)',
  python: 'Python',
  sh: 'Shell',
  bash: 'Bash',
  yaml: 'YAML',
  json: 'JSON',
  md: 'Markdown',
  css: 'CSS',
  html: 'HTML',
  sql: 'SQL',
  '': 'Plain text',
};

const RichEditor = forwardRef<MDXEditorMethods, RichEditorProps>(function RichEditor(
  { value, onChange, minHeight = '24rem', ariaLabelledBy },
  ref,
) {
  const mdxProps: MDXEditorProps = {
    markdown: value,
    onChange,
    placeholder: 'Write your post in rich-text mode…',
    contentEditableClassName: 'prose prose-slate max-w-none dark:prose-invert focus:outline-none',
    plugins: [
      headingsPlugin(),
      listsPlugin(),
      quotePlugin(),
      thematicBreakPlugin(),
      linkPlugin(),
      linkDialogPlugin(),
      imagePlugin(),
      tablePlugin(),
      codeBlockPlugin({ defaultCodeBlockLanguage: '' }),
      codeMirrorPlugin({ codeBlockLanguages }),
      markdownShortcutPlugin(),
      toolbarPlugin({
        toolbarClassName:
          'flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-900',
        toolbarContents: () => (
          <>
            <UndoRedo />
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden />
            <BoldItalicUnderlineToggles />
            <BlockTypeSelect />
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden />
            <ListsToggle />
            <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden />
            <CreateLink />
            <InsertImage />
            <InsertTable />
            <InsertCodeBlock />
            <InsertThematicBreak />
          </>
        ),
      }),
    ],
  };

  return (
    <div
      style={{ minHeight }}
      className="overflow-hidden rounded-md border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-50"
      aria-labelledby={ariaLabelledBy}
    >
      <MDXEditor ref={ref} {...mdxProps} />
    </div>
  );
});

export default RichEditor;
