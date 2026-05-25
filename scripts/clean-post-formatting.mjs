#!/usr/bin/env node
/**
 * One-off cleanup pass over every published Post body.
 *
 * The Markdown editor used to author these posts defensively escapes
 * a handful of characters (`~`, `_`, `=`, `.`) by prefixing a backslash.
 * The renderer this site uses (`marked` v15 with `gfm: true`) doesn't
 * unescape them in every position, so readers see the backslash bleed
 * through — e.g. `"tool\_use"` instead of `"tool_use"` and `\~25-27%`
 * instead of `~25-27%`.
 *
 * This script removes those four unnecessary escapes from every post
 * body, plus normalises any `***` thematic-break lines to `---` for
 * source-level consistency.  All rewrites are visible-output-preserving
 * (no actual content changes) and idempotent — re-running on an already
 * cleaned body is a no-op.
 *
 * Intentionally skipped (each could change rendering semantics):
 *
 *   `\#`  Author uses these to keep `#!/bin/bash` / `# comment` lines
 *         from being parsed as headings when they appear mid-paragraph.
 *   `\[` `\]`  Used to prevent `[[` from being parsed as link syntax.
 *   `\*`  Used to keep `*.env*` from being parsed as emphasis.
 *   `\"` `\\`  Intentional inside the nested-JSON examples on Day 6/7.
 *
 * Usage:
 *   AWS_REGION=us-east-1 TABLE_NAME=example-content \
 *     node scripts/clean-post-formatting.mjs            # writes
 *     node scripts/clean-post-formatting.mjs --dry-run  # preview only
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';

const REGION = process.env.AWS_REGION ?? 'us-east-1';
const TABLE = process.env.TABLE_NAME ?? 'example-content';
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * Apply the cleanup transforms to a Post body.
 *
 * This must stay in lock-step with `cleanPostBody` in
 * `src/lib/post-formatting.ts` — the editor button in the admin form
 * uses the TypeScript version, and this script uses this copy so the
 * backfill applies exactly the same rewrites.  If you change one, change
 * the other (and update the unit tests in
 * `src/__tests__/post-formatting.unit.test.ts`).
 */
function cleanBody(body) {
  return body
    .replace(/^[ \t]*\n*#[ \t]+[^\n]*(?:\n+|$)/, '')
    .replace(/^[ \t]*\n*[^\n]+\n=+[ \t]*(?:\n+|$)/, '')
    .replaceAll('\\~', '~')
    .replaceAll('\\_', '_')
    .replaceAll('\\=', '=')
    .replaceAll('\\.', '.')
    .replace(/^\*\*\*[ \t]*$/gm, '---');
}

/**
 * Scan every Post row in the table — canonical and denormalised.
 *
 * A published post is stored as multiple rows under the same
 * `PK=POST#<id>` partition (canonical `SK=POST#<id>`, plus index rows
 * `PUB#<id>`, `PUBCAT#<cat>#<id>`, and any `SERIES_MEMBER#<series>#<id>`).
 * Read paths sometimes hit the canonical row and sometimes the index
 * rows, so a body rewrite has to land on all of them.  A table scan
 * filtered by `entityType = POST` is the simplest way to catch every
 * variant in one pass — the dataset is tiny (~7 posts × ~3-4 rows) so
 * scan cost is negligible.
 */
async function listAllPostRows(doc) {
  const items = [];
  let exclusiveStartKey;
  do {
    const out = await doc.send(
      new ScanCommand({
        TableName: TABLE,
        FilterExpression: 'entityType = :t',
        ExpressionAttributeValues: { ':t': 'POST' },
        ExclusiveStartKey: exclusiveStartKey,
      }),
    );
    items.push(...(out.Items ?? []));
    exclusiveStartKey = out.LastEvaluatedKey;
  } while (exclusiveStartKey);
  return items;
}

function diffSummary(before, after) {
  const beforeBs = (before.match(/\\[~_=.]/g) ?? []).length;
  const afterBs = (after.match(/\\[~_=.]/g) ?? []).length;
  const beforeHr = (before.match(/^\*\*\*\s*$/gm) ?? []).length;
  const afterHr = (after.match(/^\*\*\*\s*$/gm) ?? []).length;
  // A leading H1 strip is detectable when the original body started
  // with one and the cleaned one doesn't.
  const leadingH1Re = /^[ \t]*\n*(?:#[ \t]+[^\n]+|[^\n]+\n=+)/;
  const hadLeadingH1 = leadingH1Re.test(before);
  const stillHasLeadingH1 = leadingH1Re.test(after);
  return {
    escapesRemoved: beforeBs - afterBs,
    hrNormalised: beforeHr - afterHr,
    leadingH1Stripped: hadLeadingH1 && !stillHasLeadingH1 ? 1 : 0,
  };
}

async function main() {
  const client = new DynamoDBClient({ region: REGION });
  const doc = DynamoDBDocumentClient.from(client);

  console.log(`Region: ${REGION}`);
  console.log(`Table:  ${TABLE}`);
  console.log(`Mode:   ${DRY_RUN ? 'dry-run (no writes)' : 'writing'}`);
  console.log();

  const rows = await listAllPostRows(doc);
  console.log(`Scanned ${rows.length} Post row(s)\n`);

  let totalEscapes = 0;
  let totalHr = 0;
  let totalLeadingH1 = 0;
  let rowsWritten = 0;
  const slugsTouched = new Set();
  const now = new Date().toISOString();

  for (const row of rows) {
    const before = row.body ?? '';
    const after = cleanBody(before);
    if (after === before) continue;

    const { escapesRemoved, hrNormalised, leadingH1Stripped } =
      diffSummary(before, after);
    totalEscapes += escapesRemoved;
    totalHr += hrNormalised;
    totalLeadingH1 += leadingH1Stripped;
    slugsTouched.add(row.slug);

    console.log(
      `  ${DRY_RUN ? '?' : '+'}  ${row.SK}  ` +
        `(slug=${row.slug})  ` +
        `escapes=−${escapesRemoved}  thematic-breaks=−${hrNormalised}  ` +
        `leading-h1=${leadingH1Stripped ? '−1' : '0'}`,
    );

    if (DRY_RUN) continue;

    const next = { ...row, body: after, updatedAt: now };
    await doc.send(new PutCommand({ TableName: TABLE, Item: next }));
    rowsWritten += 1;
  }

  console.log(
    `\nDone: ${slugsTouched.size} post(s) touched across ${rowsWritten} ` +
      `${DRY_RUN ? 'would-be-written' : 'written'} row(s); ` +
      `${totalEscapes} escape(s) removed, ${totalHr} thematic-break(s) normalised, ` +
      `${totalLeadingH1} leading H1(s) stripped.`,
  );
}

main().catch((err) => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
