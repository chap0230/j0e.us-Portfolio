/**
 * Auto-rebuild trigger.
 *
 * Fires a GitHub Actions `workflow_dispatch` on the Deploy workflow
 * whenever an admin write succeeds, so SSG-emitted pages
 * (`/blog/<slug>/`, `/series/<slug>/`, homepage section blobs, etc.)
 * become real static files within ~5 minutes — search-engine
 * indexable, no 404-fallback client render needed.
 *
 * Failure mode is "best effort": any error fetching the PAT, calling
 * GitHub, or parsing the response is logged but never thrown.  The
 * admin write succeeds either way; if the dispatch fails the only
 * consequence is that the static export stays one revision behind
 * the API until the next successful trigger (or the next manual
 * `git push`).
 *
 * Setup (one-time):
 *   1. Generate a fine-grained Personal Access Token in GitHub
 *      with `Actions: Read and write` permission on the deploy repo.
 *   2. Store it in SSM Parameter Store as a SecureString at the path
 *      the lambda env var `REBUILD_PAT_SSM_PARAM_NAME` points to:
 *
 *        aws ssm put-parameter \
 *          --name /example/github-pat \
 *          --type SecureString \
 *          --value 'github_pat_...' \
 *          --region us-east-1
 *
 *   3. The CDK already grants the WriteHandler `ssm:GetParameter`
 *      on that exact parameter ARN.
 */

import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm';

// Cache the PAT across warm starts so we hit SSM at most once per
// lambda container per 5 minutes.  Rotating the PAT therefore takes
// up to 5 minutes to propagate, which is the right trade for not
// rate-limiting SSM on a busy admin session.
const PAT_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedPat: string | null = null;
let cachedPatExpiresAt = 0;

let cachedSsmClient: SSMClient | null = null;
function getSsmClient(): SSMClient {
  if (!cachedSsmClient) {
    cachedSsmClient = new SSMClient({});
  }
  return cachedSsmClient;
}

async function readPat(): Promise<string | null> {
  const paramName = process.env.REBUILD_PAT_SSM_PARAM_NAME;
  if (!paramName) return null;

  if (cachedPat && Date.now() < cachedPatExpiresAt) {
    return cachedPat;
  }

  try {
    const result = await getSsmClient().send(
      new GetParameterCommand({ Name: paramName, WithDecryption: true }),
    );
    const value = result.Parameter?.Value;
    if (!value) {
      // Parameter exists but is empty — treat as "feature disabled".
      cachedPat = null;
      cachedPatExpiresAt = Date.now() + PAT_CACHE_TTL_MS;
      return null;
    }
    cachedPat = value;
    cachedPatExpiresAt = Date.now() + PAT_CACHE_TTL_MS;
    return value;
  } catch (err) {
    // ParameterNotFound on a fresh deploy is expected until the
    // operator runs `aws ssm put-parameter ...` — log at info, not
    // error, and cache the null so we don't hammer SSM.
    const message = err instanceof Error ? err.message : String(err);
    if (message.toLowerCase().includes('parameternotfound')) {
      cachedPat = null;
      cachedPatExpiresAt = Date.now() + PAT_CACHE_TTL_MS;
      return null;
    }
    console.warn('[rebuild-trigger] failed to read PAT from SSM:', message);
    return null;
  }
}

/**
 * Fire-and-forget GitHub Actions workflow_dispatch on the Deploy
 * workflow.  Awaitable so callers can keep the lambda runtime alive
 * until the HTTP request completes, but never throws — admin writes
 * succeed regardless of dispatch outcome.
 */
export async function triggerRebuild(): Promise<void> {
  const repo = process.env.REBUILD_GITHUB_REPO;
  if (!repo) return;

  const pat = await readPat();
  if (!pat) return;

  const url = `https://api.github.com/repos/${repo}/actions/workflows/deploy.yml/dispatches`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pat}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '<unread>');
      console.warn(
        `[rebuild-trigger] dispatch returned ${response.status}: ${text.slice(0, 200)}`,
      );
    }
  } catch (err) {
    console.warn(
      '[rebuild-trigger] fetch failed:',
      err instanceof Error ? err.message : err,
    );
  }
}
