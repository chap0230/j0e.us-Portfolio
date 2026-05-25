/**
 * Next.js configuration.
 *
 * Note: task 9.1 calls for `next.config.ts`, but Next.js 14 does not natively
 * support a TypeScript config file (TS config support landed in Next.js 15).
 * We use `next.config.mjs` here so the config loads correctly with the pinned
 * Next.js 14.x. Switch to `next.config.ts` when this project upgrades to
 * Next.js 15+.
 *
 * - `output: 'export'` produces a fully static site under `out/` so it can be
 *   served from S3 + CloudFront with no Node.js server (per design doc). This
 *   also shields the deployment from every Next.js runtime CVE class —
 *   Image Optimizer, RSC, Middleware, rewrites, etc. — because none of those
 *   subsystems ever run in production. See `SECURITY.md` for the formal
 *   exposure analysis if `npm audit` flags Next.js advisories.
 * - `trailingSlash: true` makes the export emit `path/index.html` files, which
 *   plays nicely with the CloudFront URL rewriter described in the design.
 * - `images.unoptimized: true` is required for static export — the default
 *   image optimizer needs a Node.js runtime which is not available in S3+CF.
 *   It also makes the Image Optimizer-related advisories non-applicable.
 *
 * Requirements: 1.1, 1.6, 12.1
 */

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  reactStrictMode: true,
  // The project's `npm run lint` script lints only `src/**/*.ts` (the Lambda
  // code).  Next's built-in build-time lint pass targets app/components/ and
  // requires `@next/eslint-plugin-next`, which is intentionally not a dep —
  // skip it here so the build is governed solely by `npm run lint`.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
