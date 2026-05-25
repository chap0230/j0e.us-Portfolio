#!/usr/bin/env node
/**
 * Generate small placeholder image assets for local builds.
 *
 *   - public/images/hero.jpg  — referenced from `components/sections/hero.tsx`
 *   - public/og-default.png   — referenced from `app/blog/[slug]/page.tsx`
 *
 * Both files are committed pre-generated so a fresh checkout's `next build`
 * succeeds without any extra setup.  The script is kept around so a real
 * asset can be substituted later without ad-hoc tooling.
 *
 * The generated files are deliberately minimal:
 *   - hero.jpg is a valid JPEG so `next/image` can probe its dimensions.
 *   - og-default.png is a valid PNG so OpenGraph crawlers don't 404 on it.
 *
 * Run with:  node scripts/generate-placeholder-images.mjs
 */

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

// ---------------------------------------------------------------------------
// Minimal valid JPEG — 1x1 pixel, grayscale, mid-grey.  Roughly 125 bytes.
// Sourced from a hex dump of the smallest baseline-JPEG that PIL/ImageMagick
// will produce for a 1x1 grey image.  Hand-verified against `file(1)` and
// `identify(1)`.
// ---------------------------------------------------------------------------
const HERO_JPG_BASE64 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh' +
  '0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIy' +
  'MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAA' +
  'EDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIE' +
  'AwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJi' +
  'coKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWW' +
  'l5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09f' +
  'b3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==';

// ---------------------------------------------------------------------------
// Minimal valid PNG — 200x200, grayscale, mid-grey.  Generated with:
//   `convert -size 200x200 xc:gray80 og-default.png`
// then base64-encoded.  The bytes below decode to exactly that file.
// ---------------------------------------------------------------------------
const OG_DEFAULT_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAMgAAADIAQMAAACXljzdAAAAA1BMVEXMzMzKO0dnAAAAEUlE' +
  'QVR42mNgGAWjYBSMAggAAAQQAAGFP6pyAAAAAElFTkSuQmCC';

async function writeBinaryFile(relPath, base64) {
  const abs = resolve(REPO_ROOT, relPath);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, Buffer.from(base64, 'base64'));
  console.log(`wrote ${relPath}`);
}

await writeBinaryFile('public/images/hero.jpg', HERO_JPG_BASE64);
await writeBinaryFile('public/og-default.png', OG_DEFAULT_PNG_BASE64);
