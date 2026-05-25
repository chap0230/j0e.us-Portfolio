#!/usr/bin/env node
/**
 * One-off seed script for the Projects collection.
 *
 * Idempotent — projects are deduplicated by `githubUrl` so re-running
 * picks up where it left off without creating duplicates.  Add new
 * entries to the `PROJECTS` array below and re-run.
 *
 * Usage:
 *   AWS_REGION=us-east-1 TABLE_NAME=example-content \
 *     node scripts/seed-projects.mjs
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
 * Replace with your own projects. `githubUrl` is the dedupe key on re-run.
 *
 * Fields:
 *   - `title`       (required): Project name.
 *   - `description` (required): Short summary.
 *   - `techStack`   (required): Array of tech labels rendered as chips.
 *   - `githubUrl`   (required): Canonical source link, used for dedupe.
 *   - `liveDemoUrl` (optional): URL to a live demo, or `null` if none.
 */
const PROJECTS = [
  {
    title: 'Example Project',
    description: 'Short description of what this project does and why it exists.',
    techStack: ['TypeScript', 'AWS Lambda', 'DynamoDB'],
    githubUrl: 'https://github.com/example/example-project',
    liveDemoUrl: null,
  },
];

async function listExisting(doc) {
  const out = await doc.send(
    new QueryCommand({
      TableName: TABLE,
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: { ':pk': 'PROJECT#all' },
    }),
  );
  return out.Items ?? [];
}

function buildItem(p) {
  const id = randomUUID();
  const now = new Date().toISOString();
  return {
    PK: `PROJECT#${id}`,
    SK: `PROJECT#${id}`,
    GSI1PK: 'PROJECT#all',
    GSI1SK: now,
    id,
    entityType: 'PROJECT',
    title: p.title,
    description: p.description,
    techStack: p.techStack,
    githubUrl: p.githubUrl,
    liveDemoUrl: p.liveDemoUrl ?? null,
    createdAt: now,
    updatedAt: now,
  };
}

async function main() {
  const client = new DynamoDBClient({ region: REGION });
  const doc = DynamoDBDocumentClient.from(client);

  console.log(`Region: ${REGION}`);
  console.log(`Table:  ${TABLE}`);
  console.log(`Source: ${PROJECTS.length} project(s) queued`);

  const existing = await listExisting(doc);
  const existingUrls = new Set(existing.map((p) => p.githubUrl));
  console.log(`Existing: ${existing.length} project(s) already in the table`);

  let created = 0;
  let skipped = 0;

  for (const p of PROJECTS) {
    if (existingUrls.has(p.githubUrl)) {
      skipped += 1;
      continue;
    }
    const item = buildItem(p);
    if (DRY_RUN) {
      console.log(`  [dry-run] + ${p.title}`);
    } else {
      await doc.send(new PutCommand({ TableName: TABLE, Item: item }));
      console.log(`  + ${p.title}`);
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
