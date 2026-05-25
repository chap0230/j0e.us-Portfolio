'use client';

/**
 * Static monthly-cost table for the admin "About build" page.
 *
 * Numbers are order-of-magnitude estimates for a personal portfolio
 * (~10k page views/month, ~100 admin writes, ~50 published posts).
 * They mirror the figures in the project README's "Cost estimation"
 * section — update both places together when the architecture or
 * pricing changes.
 */

interface CostRow {
  service: string;
  estimate: string;
  notes: string;
}

const ROWS: readonly CostRow[] = [
  {
    service: 'Route 53',
    estimate: '$0.50',
    notes: 'Flat $0.50 per hosted zone. DNS queries negligible at this scale.',
  },
  {
    service: 'CloudFront',
    estimate: '~$0.00',
    notes: 'Always-free tier: 1 TB egress + 10M requests/mo. Personal site uses <1%.',
  },
  {
    service: 'CloudFront Functions',
    estimate: '~$0.00',
    notes: 'Free tier 2M invocations/mo. The URL rewriter runs on every viewer request but stays well under the cap.',
  },
  {
    service: 'API Gateway (HTTP API)',
    estimate: '~$0.01',
    notes: '$1.00 per million calls. CloudFront caching keeps origin hits to ~10–20k/mo.',
  },
  {
    service: 'Lambda',
    estimate: '~$0.00',
    notes: 'Always-free tier 1M requests + 400k GB-seconds/mo. Both handlers fit comfortably.',
  },
  {
    service: 'DynamoDB (on-demand)',
    estimate: '~$0.01',
    notes: 'Whole dataset <5 MB. PITR adds $0.20/GB-mo = fractions of a cent.',
  },
  {
    service: 'S3 (site + asset buckets)',
    estimate: '~$0.02',
    notes: '~20–50 MB static export + ~100–500 MB media at $0.023/GB-mo + minimal request charges.',
  },
  {
    service: 'Cognito',
    estimate: 'Free',
    notes: 'Always-free up to 10,000 MAU. This site has 1 MAU.',
  },
  {
    service: 'ACM',
    estimate: 'Free',
    notes: 'Public TLS certificates issued and renewed at no cost.',
  },
  {
    service: 'SSM Parameter Store',
    estimate: 'Free',
    notes: 'Standard parameters are free. Used for distribution ID + GitHub PAT.',
  },
  {
    service: 'CloudWatch Logs',
    estimate: '~$0.01',
    notes: '$0.50/GB ingested. Lambda emits a few MB/month at this traffic.',
  },
];

const TOTAL_RECURRING = '~$0.55 – $0.70 / month';
const ONE_TIME = 'Domain registration varies by registrar — `.us` ~$5/yr, `.io` $30–60/yr.';

export function CostEstimateTable(): JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-50 dark:bg-slate-900">
            <tr>
              <th
                scope="col"
                className="px-3 py-2 text-left font-semibold text-slate-700 dark:text-slate-200"
              >
                Service
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-right font-semibold text-slate-700 dark:text-slate-200"
              >
                Est. (USD/mo)
              </th>
              <th
                scope="col"
                className="px-3 py-2 text-left font-semibold text-slate-700 dark:text-slate-200"
              >
                Notes
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr
                key={row.service}
                className="border-t border-slate-200 dark:border-slate-700"
              >
                <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-100">
                  {row.service}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                  {row.estimate}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                  {row.notes}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-900">
              <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-50">
                Recurring total
              </td>
              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                {TOTAL_RECURRING}
              </td>
              <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                Dominated by the Route 53 hosted zone.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        <strong>One-time / yearly:</strong> {ONE_TIME}
      </p>
    </div>
  );
}
