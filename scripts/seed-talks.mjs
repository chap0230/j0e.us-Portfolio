#!/usr/bin/env node
/**
 * One-off seed script for the Talks archive.
 *
 * Writes the 30-entry historical talks list straight to the
 * `<namePrefix>-content` DynamoDB table.  Idempotent — talks are
 * deduplicated by (year, eventName, sessionTitle) so re-running the
 * script after a partial failure picks up where it left off without
 * creating duplicates.
 *
 * Usage:
 *   AWS_REGION=us-east-1 TABLE_NAME=example-content \
 *     node scripts/seed-talks.mjs
 *
 *   (Both env vars have safe defaults — `us-east-1` and `example-content`.)
 *
 * Requires the calling shell to have AWS credentials with
 * `dynamodb:Query` on the table's GSI1 and `dynamodb:PutItem` on the
 * table itself.  The site operator's local AWS profile already covers
 * this — the script does not need any of the CI deploy permissions.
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

/**
 * Source data — replace with your own talks. `(year, eventName, sessionTitle)`
 * is treated as the natural key for dedupe on re-run.
 *
 * Field conventions:
 *   - `sessionId` and `sessionType` can be `null` when not applicable.
 *   - `description` is omitted by default (set to `null` in buildItem).
 *   - `contentCsat` / `speakerCsat` are part of the Talk schema but are
 *     not seeded from this file — fill them in via the admin UI when
 *     public post-event satisfaction data is available.
 */
const TALKS = [
  { year: 2024, eventName: 'Example Conference', sessionId: 'EX101', sessionTitle: 'An example session title', sessionType: 'Breakout' },
  { year: 2023, eventName: 'Example User Group', sessionId: null, sessionTitle: 'Another example talk', sessionType: 'Keynote' },
];

/**
 * (year, eventName, sessionTitle) is treated as the natural key for
 * dedupe — the data set has multiple talks with the same session id
 * across years (e.g. ARC301 repeats), so we can't just key on
 * sessionId.  Case-insensitive to soften manual-edit drift.
 */
function identity(t) {
  return `${t.year}|${t.eventName.toLowerCase()}|${t.sessionTitle.toLowerCase()}`;
}

async function listExistingTalks(doc) {
  const out = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': 'TALK#all' },
    }),
  );
  return out.Items ?? [];
}

function buildItem(t) {
  const id = randomUUID();
  const now = new Date().toISOString();
  return {
    PK: `TALK#${id}`,
    SK: `TALK#${id}`,
    GSI1PK: 'TALK#all',
    GSI1SK: String(t.year).padStart(4, '0'),
    id,
    entityType: 'TALK',
    eventName: t.eventName,
    sessionTitle: t.sessionTitle,
    year: t.year,
    description: null,
    recordingUrl: null,
    sessionPageUrl: null,
    sessionId: t.sessionId ?? null,
    sessionType: t.sessionType ?? null,
    contentCsat: t.contentCsat ?? null,
    speakerCsat: t.speakerCsat ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

async function main() {
  const client = new DynamoDBClient({ region: REGION });
  const doc = DynamoDBDocumentClient.from(client);

  console.log(`Region: ${REGION}`);
  console.log(`Table:  ${TABLE}`);
  console.log(`Source: ${TALKS.length} talks queued`);

  const existing = await listExistingTalks(doc);
  const existingKeys = new Set(existing.map(identity));
  console.log(`Existing: ${existing.length} talks already in the table`);

  let created = 0;
  let skipped = 0;

  for (const t of TALKS) {
    if (existingKeys.has(identity(t))) {
      skipped += 1;
      continue;
    }
    const item = buildItem(t);
    await doc.send(new PutCommand({ TableName: TABLE, Item: item }));
    console.log(`  + ${t.year}  ${t.eventName} — ${t.sessionTitle}`);
    created += 1;
  }

  console.log(`\nDone: ${created} created, ${skipped} already existed.`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
