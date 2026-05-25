/**
 * CloudFront cache invalidation helper.
 *
 * When the WriteHandler publishes, unpublishes, or deletes a Post we issue a
 * targeted invalidation against the CloudFront distribution that fronts the
 * site. This guarantees the post detail page, the feed listing, and the RSS
 * feed flush within seconds rather than waiting for the cache TTL to expire.
 *
 * The paths invalidated for a single post are exactly:
 *
 *   /blog/<slug>     — the post detail page
 *   /blog            — the feed listing
 *   /feed.xml        — the RSS feed
 *
 * Per the design doc (Caching Strategy / Cache Invalidation on Content Change)
 * and Requirements 9.7, 9.8, 9.10 — these three paths cover every cached
 * surface affected by a single post mutation. A full `/*` invalidation is
 * reserved for deployments.
 *
 * Configuration (audit finding 4.13)
 * ----------------------------------
 * The distribution ID is sourced in this order, on Lambda cold start:
 *
 *   1. `CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM` — name of an SSM parameter
 *      that FrontendStack populates with the live distribution ID.  This is
 *      the production path and breaks the Api ↔ Frontend cross-stack cycle
 *      (Api can't import the ID directly without forming a deploy cycle —
 *      see `infra/lib/api-stack.ts` and `infra/lib/frontend-stack.ts`).
 *
 *   2. `CLOUDFRONT_DISTRIBUTION_ID` — direct env var.  Retained for tests
 *      and for any caller that wants to bypass SSM (local emulators, etc.).
 *
 * Resolution happens once per cold start; the resolved value is cached
 * inside the singleton invalidator and therefore reused across every
 * invocation that lands on the warm Lambda instance.  The SSM read costs
 * one `GetParameter` call per cold start (negligible).
 *
 * Error policy
 * ------------
 * Cache invalidation is a best-effort post-write side effect. If the
 * underlying DynamoDB write succeeded but the CloudFront API call fails
 * (throttling, transient outage, IAM hiccup) we MUST NOT bubble the error up
 * to the caller — doing so would surface a 500 to the Admin UI for a request
 * that actually persisted successfully, and Joe would be tempted to retry,
 * resulting in duplicate writes.
 *
 * Instead, invalidation errors are logged via `console.error` (visible in
 * CloudWatch Logs) and swallowed. The cached content will eventually expire
 * via TTL (≤ 1 hour for /blog/* and /feed.xml — see CloudFront cache
 * behaviors table) so the site remains correct even when invalidation fails.
 *
 * Requirements: 9.7, 9.8, 9.10
 */

import {
  CloudFrontClient,
  CreateInvalidationCommand,
} from '@aws-sdk/client-cloudfront';
import {
  GetParameterCommand,
  SSMClient,
} from '@aws-sdk/client-ssm';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface InvalidatorDeps {
  /** CloudFront SDK client used to issue invalidation commands. */
  client: CloudFrontClient;
  /** ID of the CloudFront distribution to invalidate. */
  distributionId: string;
}

export interface Invalidator {
  /**
   * Invalidate all CloudFront paths affected by a single post mutation.
   *
   * @param slug The post's slug — used to construct `/blog/<slug>`.
   * @param id   The post's UUID — used to derive a unique CallerReference so
   *             repeat invocations within the same millisecond do not collide.
   */
  invalidatePostPaths(slug: string, id: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Build an {@link Invalidator} bound to the given CloudFront client and
 * distribution ID. Tests inject a stub client; production code uses
 * {@link getDefaultInvalidator}.
 */
export function createCloudFrontInvalidator(deps: InvalidatorDeps): Invalidator {
  const { client, distributionId } = deps;

  async function invalidatePostPaths(slug: string, id: string): Promise<void> {
    const items = [`/blog/${slug}`, '/blog', '/feed.xml'];
    const command = new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        Paths: {
          Quantity: items.length,
          Items: items,
        },
        // CallerReference must be unique per invalidation request — combining
        // the post id with the current epoch millis gives us a deterministic,
        // non-colliding value that is also useful when grepping CloudWatch.
        CallerReference: `post-${id}-${Date.now()}`,
      },
    });

    try {
      await client.send(command);
    } catch (err) {
      // See "Error policy" header comment — invalidation failures are logged
      // and swallowed so that a successful DynamoDB write is not undone by a
      // CloudFront-side hiccup. The cached content will expire via TTL.
      // eslint-disable-next-line no-console
      console.error('[invalidation] CloudFront invalidation failed', {
        slug,
        id,
        distributionId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { invalidatePostPaths };
}

// ---------------------------------------------------------------------------
// Distribution ID resolution
// ---------------------------------------------------------------------------

/**
 * Resolves the distribution ID at cold start using the precedence documented
 * in the file header: SSM parameter first (production), then env var
 * (tests / fallback).  Exported only for testing.
 */
export async function resolveDistributionId(
  deps: { ssm: SSMClient; env: NodeJS.ProcessEnv },
): Promise<string> {
  const { ssm, env } = deps;

  // Preferred: SSM parameter name supplied by ApiStack.  This is the
  // cycle-breaker for the Api ↔ Frontend cross-stack dependency (see file
  // header).  Read once per cold start.
  const paramName = env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM;
  if (paramName !== undefined && paramName.length > 0) {
    const result = await ssm.send(
      new GetParameterCommand({ Name: paramName }),
    );
    const value = result.Parameter?.Value;
    if (value === undefined || value.length === 0) {
      throw new Error(
        `SSM parameter "${paramName}" returned no value; cannot construct ` +
          `default invalidator.`,
      );
    }
    return value;
  }

  // Fallback: direct env var.  Kept for tests, local development, and any
  // caller that wants to bypass SSM entirely.
  const direct = env.CLOUDFRONT_DISTRIBUTION_ID;
  if (direct !== undefined && direct.length > 0) {
    return direct;
  }

  throw new Error(
    'Neither CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM nor ' +
      'CLOUDFRONT_DISTRIBUTION_ID environment variable is set; cannot ' +
      'construct default invalidator.',
  );
}

// ---------------------------------------------------------------------------
// Default invalidator (lazy, env-driven)
// ---------------------------------------------------------------------------

let cachedDefaultInvalidator: Invalidator | null = null;
let cachedDefaultInvalidatorPromise: Promise<Invalidator> | null = null;
let cachedDefaultClient: CloudFrontClient | null = null;
let cachedDefaultSsmClient: SSMClient | null = null;

/**
 * Returns a singleton {@link Invalidator} bound to a default CloudFront
 * client and the distribution ID resolved per the file-header precedence
 * (SSM parameter → env var).
 *
 * Lambda handlers should use this; tests should call
 * {@link createCloudFrontInvalidator} directly with an injected client.
 *
 * Returns a `Promise<Invalidator>` because the SSM lookup is async; the
 * promise is itself memoised so repeated calls during cold start coalesce
 * into a single GetParameter call.
 *
 * Backwards-compatibility note
 * ----------------------------
 * Some existing call sites use `getDefaultInvalidator()` synchronously and
 * expect an `Invalidator`.  When `CLOUDFRONT_DISTRIBUTION_ID` is set
 * (the legacy/test path) we still satisfy that contract by resolving
 * synchronously.  When only `CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM` is set,
 * the call returns a Proxy that defers `invalidatePostPaths` onto the SSM
 * resolution — so callers do not need to be retrofitted to `await`.
 */
export function getDefaultInvalidator(): Invalidator {
  if (cachedDefaultInvalidator) return cachedDefaultInvalidator;

  // Fast path — direct env var, no SSM round-trip.  Preserves the original
  // synchronous contract for tests and local dev.
  const direct = process.env.CLOUDFRONT_DISTRIBUTION_ID;
  if (direct !== undefined && direct.length > 0) {
    if (!cachedDefaultClient) {
      cachedDefaultClient = new CloudFrontClient({});
    }
    cachedDefaultInvalidator = createCloudFrontInvalidator({
      client: cachedDefaultClient,
      distributionId: direct,
    });
    return cachedDefaultInvalidator;
  }

  // SSM path — return a deferred wrapper that resolves the parameter on the
  // first `invalidatePostPaths` call and re-uses the result thereafter.
  const paramName = process.env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM;
  if (paramName === undefined || paramName.length === 0) {
    throw new Error(
      'Neither CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM nor ' +
        'CLOUDFRONT_DISTRIBUTION_ID environment variable is set; cannot ' +
        'construct default invalidator.',
    );
  }

  const ensureInvalidator = async (): Promise<Invalidator> => {
    if (cachedDefaultInvalidatorPromise) return cachedDefaultInvalidatorPromise;
    cachedDefaultInvalidatorPromise = (async () => {
      if (!cachedDefaultSsmClient) {
        cachedDefaultSsmClient = new SSMClient({});
      }
      const distributionId = await resolveDistributionId({
        ssm: cachedDefaultSsmClient,
        env: process.env,
      });
      if (!cachedDefaultClient) {
        cachedDefaultClient = new CloudFrontClient({});
      }
      const invalidator = createCloudFrontInvalidator({
        client: cachedDefaultClient,
        distributionId,
      });
      cachedDefaultInvalidator = invalidator;
      return invalidator;
    })();
    return cachedDefaultInvalidatorPromise;
  };

  // Deferred Invalidator — keeps the synchronous return contract intact.
  return {
    async invalidatePostPaths(slug: string, id: string): Promise<void> {
      const inv = await ensureInvalidator();
      await inv.invalidatePostPaths(slug, id);
    },
  };
}

/**
 * Clears the cached default invalidator (test hook).
 */
export function resetDefaultInvalidator(): void {
  cachedDefaultInvalidator = null;
  cachedDefaultInvalidatorPromise = null;
  cachedDefaultClient = null;
  cachedDefaultSsmClient = null;
}
