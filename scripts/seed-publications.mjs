#!/usr/bin/env node
/**
 * One-off seed script for the Publications collection.
 *
 * Writes the 12-entry historical publications list straight to the
 * `<namePrefix>-content` DynamoDB table.  Idempotent — publications are
 * deduplicated by `externalUrl` (URLs are the natural identity for an
 * external publication) so re-running picks up where it left off without
 * creating duplicates.
 *
 * Usage:
 *   AWS_REGION=us-east-1 TABLE_NAME=example-content \
 *     node scripts/seed-publications.mjs
 *
 *   --dry-run  Print what would be written without touching the table.
 *
 * Requires `dynamodb:Query` on GSI1 and `dynamodb:PutItem` on the table.
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';

const REGION = process.env.AWS_REGION ?? 'us-east-1';
const TABLE = process.env.TABLE_NAME ?? 'example-content';
const DRY_RUN = process.argv.includes('--dry-run');

/**
 * Source data — replace with your own publications.
 *
 * Fields:
 *   - `title`         (required): Display title.
 *   - `venue`         (required): Publisher / event name.
 *   - `publishedDate` (required): ISO `YYYY-MM-DD`.
 *   - `externalUrl`   (required): Canonical link to the publication. Used
 *                                 as the dedupe key on re-run.
 *   - `description`   (optional): Short summary. `null` if omitted.
 */
const PUBLICATIONS = [
  {
    title: 'Example publication title',
    venue: 'Example Venue',
    publishedDate: '2024-01-15',
    externalUrl: 'https://example.com/publications/example-1',
    description:
      'Replace this entry with one of your real publications. The `externalUrl` is used as the dedupe key on re-run.',
  },
  {
    title: 'Another example publication',
    venue: 'Example Conference',
    publishedDate: '2023-06-01',
    externalUrl: 'https://example.com/publications/example-2',
    description: null,
  },
];

async function listExisting(doc) {
  const out = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': 'PUBLICATION#all' },
    }),
  );
  return out.Items ?? [];
}

function buildItem(p) {
  const id = randomUUID();
  const now = new Date().toISOString();
  return {
    PK: `PUBLICATION#${id}`,
    SK: `PUBLICATION#${id}`,
    GSI1PK: 'PUBLICATION#all',
    GSI1SK: p.publishedDate,
    id,
    entityType: 'PUBLICATION',
    title: p.title,
    venue: p.venue,
    publishedDate: p.publishedDate,
    externalUrl: p.externalUrl,
    description: p.description ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

async function main() {
  const client = new DynamoDBClient({ region: REGION });
  const doc = DynamoDBDocumentClient.from(client);

  console.log(`Region: ${REGION}`);
  console.log(`Table:  ${TABLE}`);
  console.log(`Source: ${PUBLICATIONS.length} publications queued`);

  const existing = await listExisting(doc);
  const existingUrls = new Set(existing.map((p) => p.externalUrl));
  console.log(`Existing: ${existing.length} publications already in the table`);

  let created = 0;
  let skipped = 0;

  for (const p of PUBLICATIONS) {
    if (existingUrls.has(p.externalUrl)) {
      skipped += 1;
      continue;
    }
    const item = buildItem(p);
    if (DRY_RUN) {
      console.log(`  [dry-run] + ${p.publishedDate}  ${p.title}`);
    } else {
      await doc.send(new PutCommand({ TableName: TABLE, Item: item }));
      console.log(`  + ${p.publishedDate}  ${p.title}`);
    }
    created += 1;
  }

  console.log(
    `\nDone: ${created} ${DRY_RUN ? 'would be created' : 'created'}, ${skipped} already existed.`,
  );
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
