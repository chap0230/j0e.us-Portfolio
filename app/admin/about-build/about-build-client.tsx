'use client';

import { ArchitectureDiagram } from './architecture-diagram';
import { CostEstimateTable } from './cost-estimate-table';

/**
 * Body of `/admin/about-build`.  Renders the architecture diagram, the
 * monthly cost estimate, and a short list of the assumptions baked
 * into the cost numbers.
 *
 * The diagram and the table are both static — they describe shape
 * not runtime state — so the page makes no API calls.  When the
 * deployed architecture changes (new AWS service, new flow), update
 * the SVG in [./architecture-diagram.tsx] and the rows in
 * [./cost-estimate-table.tsx] together.
 */
export function AboutBuildClient(): JSX.Element {
  return (
    <section className="flex flex-col gap-10">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-50">
          About this build
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          What runs on AWS to serve this site, and roughly what it costs each
          month.
        </p>
      </header>

      <section aria-labelledby="architecture-heading" className="flex flex-col gap-3">
        <h2
          id="architecture-heading"
          className="text-lg font-semibold text-slate-900 dark:text-slate-50"
        >
          Architecture
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Four CDK stacks make up the deploy:{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">
            Storage
          </code>{' '}
          (DynamoDB + asset bucket),{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">
            Api
          </code>{' '}
          (Cognito + API Gateway + Lambda),{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">
            Frontend
          </code>{' '}
          (Route 53 + ACM + CloudFront + site bucket), and{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 text-xs dark:bg-slate-800">
            Cicd
          </code>{' '}
          (GitHub OIDC + deploy role).
        </p>
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-950">
          <ArchitectureDiagram />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Every viewer request terminates at CloudFront. The CloudFront
          Function at the viewer-request stage rewrites clean URLs (adds{' '}
          <code>index.html</code>) and dispatches dynamic admin/series routes
          to their build-time placeholders. Blog posts use a hybrid model:
          posts ≥ 24 hours since last edit get statically pre-rendered with
          per-post OG tags; newer posts fall through CloudFront&apos;s 403
          handler to the smart 404 router, which mounts a client-side
          fallback that fetches the post live.
        </p>
      </section>

      <section aria-labelledby="cost-heading" className="flex flex-col gap-3">
        <h2
          id="cost-heading"
          className="text-lg font-semibold text-slate-900 dark:text-slate-50"
        >
          Estimated monthly AWS cost
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Sized for a personal portfolio at roughly <strong>10,000 page
          views/month</strong>, ~100 admin operations, and a single MAU
          (you). Most services stay inside their AWS Free Tier; Route 53 is
          the only line item that&apos;s never free.
        </p>
        <CostEstimateTable />
        <details className="text-xs text-slate-500 dark:text-slate-400">
          <summary className="cursor-pointer font-medium">Assumptions</summary>
          <ul className="mt-2 list-inside list-disc space-y-1">
            <li>
              CloudFront caches static pages and assets for up to 24 hours
              (max-TTL is set in [infra/lib/frontend-stack.ts](infra/lib/frontend-stack.ts)), so
              origin fetches scale with unique paths × cache windows, not
              raw page-view count.
            </li>
            <li>
              DynamoDB is on-demand. With the entire dataset measured in MB
              not GB, even a thousand admin writes/month round to fractions
              of a cent.
            </li>
            <li>
              Lambda is reserved-concurrency 100 on each handler. The
              free tier covers 1M requests + 400K GB-seconds/month — the
              cache means we use a small fraction of that.
            </li>
            <li>
              Cognito is free up to 10,000 MAU; this site has 1 MAU.
            </li>
            <li>
              ACM public certificates renew automatically at no cost.
            </li>
            <li>
              Domain registration is <em>not</em> billed by AWS unless you
              also registered the domain through Route 53 — figures here
              don&apos;t include registrar fees.
            </li>
          </ul>
        </details>
      </section>
    </section>
  );
}
