'use client';

/**
 * Inline SVG architecture diagram for the admin "About build" page.
 *
 * The same flow is depicted as a Mermaid graph in the project README
 * — this hand-written SVG is the in-app counterpart so the diagram
 * stays readable without pulling Mermaid (~500 kB) into the admin
 * bundle.  When the deployed architecture changes, update this file
 * AND the Mermaid block in [README.md] together.
 *
 * Layout (viewBox 960 × 700):
 *   Row 1 (y≈10)   — clients (visitor browser, admin browser)
 *   Row 2 (y≈90)   — edge: Route 53, CloudFront (+ URL rewriter), ACM
 *   Row 3 (y≈210)  — origins: S3 Site, API Gateway, S3 Asset, Cognito
 *   Row 4 (y≈320)  — compute: Lambda Read, Lambda Write
 *   Row 5 (y≈430)  — data/triggers: DynamoDB, SSM Param, GitHub workflow_dispatch
 *   Row 6 (y≈560)  — CI/CD lane: GitHub Actions → OIDC → IAM Role → CloudFormation
 */

// Tailwind class strings keyed by "service category" so colours stay
// consistent across boxes.  Each pairing sets the box fill + border
// for both light and dark mode.
const CATEGORY_CLASS: Record<string, string> = {
  client:
    'fill-slate-100 stroke-slate-400 dark:fill-slate-800 dark:stroke-slate-500',
  edge: 'fill-sky-50 stroke-sky-500 dark:fill-sky-950 dark:stroke-sky-400',
  storage:
    'fill-emerald-50 stroke-emerald-500 dark:fill-emerald-950 dark:stroke-emerald-400',
  compute:
    'fill-orange-50 stroke-orange-500 dark:fill-orange-950 dark:stroke-orange-400',
  identity:
    'fill-rose-50 stroke-rose-500 dark:fill-rose-950 dark:stroke-rose-400',
  devops:
    'fill-violet-50 stroke-violet-500 dark:fill-violet-950 dark:stroke-violet-400',
};

function ServiceBox({
  x,
  y,
  w,
  h,
  category,
  title,
  subtitle,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  category: keyof typeof CATEGORY_CLASS;
  title: string;
  subtitle?: string;
}): JSX.Element {
  return (
    <g>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={6}
        ry={6}
        className={CATEGORY_CLASS[category]}
        strokeWidth={1.5}
      />
      <text
        x={x + w / 2}
        y={subtitle ? y + h / 2 - 4 : y + h / 2 + 4}
        textAnchor="middle"
        className="fill-slate-900 dark:fill-slate-100"
        fontSize={12}
        fontWeight={600}
      >
        {title}
      </text>
      {subtitle ? (
        <text
          x={x + w / 2}
          y={y + h / 2 + 12}
          textAnchor="middle"
          className="fill-slate-600 dark:fill-slate-300"
          fontSize={10}
        >
          {subtitle}
        </text>
      ) : null}
    </g>
  );
}

function Arrow({
  d,
  label,
  labelX,
  labelY,
  dashed = false,
}: {
  d: string;
  label?: string;
  labelX?: number;
  labelY?: number;
  dashed?: boolean;
}): JSX.Element {
  return (
    <g className="text-slate-500 dark:text-slate-400">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.2}
        strokeDasharray={dashed ? '4 3' : undefined}
        markerEnd="url(#arrowhead)"
      />
      {label && labelX != null && labelY != null ? (
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          fontSize={10}
          className="fill-slate-500 dark:fill-slate-400"
        >
          {label}
        </text>
      ) : null}
    </g>
  );
}

export function ArchitectureDiagram(): JSX.Element {
  return (
    <svg
      viewBox="0 0 960 700"
      role="img"
      aria-label="AWS architecture for the site. Visitor browsers and the admin browser reach CloudFront over HTTPS via Route 53 with an ACM TLS certificate. CloudFront routes / to a private S3 site bucket, /api/* to an API Gateway HTTP API guarded by a Cognito JWT authorizer, and /assets/* to a private S3 asset bucket. The API dispatches to a Lambda read handler or a Lambda write handler; both read and write a single-table DynamoDB. The write handler reads SSM Parameter Store for the CloudFront distribution ID and the GitHub PAT, issues CloudFront invalidations directly, and triggers the GitHub Actions deploy workflow via workflow_dispatch. Deployments use GitHub OIDC to assume a least-privilege IAM role, which then drives CloudFormation to provision the Storage, Api, and Frontend stacks."
      className="block w-full max-w-full"
    >
      <defs>
        <marker
          id="arrowhead"
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={6}
          markerHeight={6}
          orient="auto-start-reverse"
        >
          <path
            d="M 0 0 L 10 5 L 0 10 z"
            className="fill-slate-500 dark:fill-slate-400"
          />
        </marker>
      </defs>

      {/* Row 1 — Clients */}
      <ServiceBox
        x={250}
        y={10}
        w={160}
        h={40}
        category="client"
        title="Visitor browser"
        subtitle="public reads"
      />
      <ServiceBox
        x={550}
        y={10}
        w={160}
        h={40}
        category="client"
        title="Admin browser"
        subtitle="Cognito sign-in + writes"
      />

      {/* Visitor + Admin → CloudFront */}
      <Arrow d="M 330 50 L 430 80" label="HTTPS" labelX={362} labelY={68} />
      <Arrow d="M 630 50 L 530 80" label="HTTPS" labelX={598} labelY={68} />

      {/* Row 2 — Edge layer */}
      <ServiceBox
        x={40}
        y={90}
        w={140}
        h={50}
        category="edge"
        title="Route 53"
        subtitle="apex + www zone"
      />
      <ServiceBox
        x={340}
        y={80}
        w={280}
        h={70}
        category="edge"
        title="CloudFront"
        subtitle="OAC · URL rewriter · HSTS"
      />
      <ServiceBox
        x={780}
        y={90}
        w={140}
        h={50}
        category="edge"
        title="ACM cert"
        subtitle="us-east-1"
      />

      {/* Route 53 alias → CloudFront */}
      <Arrow d="M 180 115 L 338 115" label="alias" labelX={258} labelY={108} />
      {/* ACM cert → CloudFront */}
      <Arrow
        d="M 780 115 L 622 115"
        label="TLS cert"
        labelX={702}
        labelY={108}
        dashed
      />

      {/* Row 3 — Origins */}
      <ServiceBox
        x={40}
        y={210}
        w={140}
        h={60}
        category="storage"
        title="S3 Site Bucket"
        subtitle="static export (private)"
      />
      <ServiceBox
        x={340}
        y={210}
        w={280}
        h={60}
        category="edge"
        title="API Gateway (HTTP API)"
        subtitle="50 RPS sustained · JWT authorizer"
      />
      <ServiceBox
        x={780}
        y={210}
        w={140}
        h={60}
        category="storage"
        title="S3 Asset Bucket"
        subtitle="media (private, OAC)"
      />

      {/* CloudFront → origins */}
      <Arrow
        d="M 360 150 C 200 150 110 180 110 210"
        label="/"
        labelX={150}
        labelY={180}
      />
      <Arrow d="M 480 150 L 480 210" label="/api/*" labelX={500} labelY={180} />
      <Arrow
        d="M 600 150 C 760 150 850 180 850 210"
        label="/assets/*"
        labelX={820}
        labelY={180}
      />

      {/* Row 4 — Compute + Identity */}
      <ServiceBox
        x={180}
        y={320}
        w={160}
        h={50}
        category="compute"
        title="Lambda · Read"
        subtitle="GET handlers"
      />
      <ServiceBox
        x={400}
        y={320}
        w={180}
        h={50}
        category="compute"
        title="Lambda · Write"
        subtitle="POST/PUT/DELETE + JWT"
      />
      <ServiceBox
        x={640}
        y={320}
        w={180}
        h={50}
        category="identity"
        title="Cognito User Pool"
        subtitle="TOTP MFA required"
      />

      {/* API Gateway → Lambdas */}
      <Arrow d="M 420 270 L 260 320" label="GET" labelX={325} labelY={300} />
      <Arrow d="M 500 270 L 500 320" />
      {/* API Gateway → Cognito (JWT validate) */}
      <Arrow
        d="M 620 240 L 640 340"
        label="JWT validate"
        labelX={700}
        labelY={295}
        dashed
      />
      {/* Admin browser → Cognito (sign-in path) */}
      <Arrow
        d="M 710 35 C 840 35 800 290 730 320"
        label="sign in"
        labelX={835}
        labelY={170}
        dashed
      />

      {/* Row 5 — Data + Triggers */}
      <ServiceBox
        x={120}
        y={430}
        w={200}
        h={50}
        category="storage"
        title="DynamoDB"
        subtitle="single table · PITR · del-prot"
      />
      <ServiceBox
        x={360}
        y={430}
        w={180}
        h={50}
        category="devops"
        title="SSM Parameter Store"
        subtitle="dist-id · GitHub PAT"
      />
      <ServiceBox
        x={580}
        y={430}
        w={260}
        h={50}
        category="devops"
        title="GitHub Actions deploy.yml"
        subtitle="push to main · daily cron · dispatch"
      />

      {/* Lambdas → DynamoDB */}
      <Arrow d="M 260 370 L 220 430" />
      <Arrow d="M 480 370 L 260 430" />
      {/* Lambda Write → S3 Asset Bucket (presigned URL) */}
      <Arrow
        d="M 560 320 C 700 290 850 280 850 270"
        label="presign + put"
        labelX={755}
        labelY={282}
        dashed
      />
      {/* Lambda Write → SSM Param */}
      <Arrow d="M 490 370 L 440 430" label="read" labelX={476} labelY={400} />
      {/* Lambda Write → CloudFront (invalidation, dashed long curve) */}
      <Arrow
        d="M 540 320 C 540 220 540 150 622 130"
        label="invalidate"
        labelX={555}
        labelY={220}
        dashed
      />
      {/* Lambda Write → GitHub Actions (workflow_dispatch) */}
      <Arrow
        d="M 580 360 C 620 380 660 410 700 430"
        label="workflow_dispatch"
        labelX={685}
        labelY={390}
      />

      {/* Row 6 — CI/CD lane */}
      <line
        x1={40}
        y1={520}
        x2={920}
        y2={520}
        className="stroke-slate-300 dark:stroke-slate-700"
        strokeWidth={1}
        strokeDasharray="3 3"
      />
      <text
        x={48}
        y={538}
        fontSize={11}
        fontWeight={600}
        className="fill-slate-500 dark:fill-slate-400"
      >
        CI/CD
      </text>

      <ServiceBox
        x={40}
        y={560}
        w={170}
        h={60}
        category="devops"
        title="GitHub Actions"
        subtitle="deploy.yml runner"
      />
      <ServiceBox
        x={250}
        y={560}
        w={170}
        h={60}
        category="identity"
        title="OIDC Provider"
        subtitle="token.actions.githubusercontent.com"
      />
      <ServiceBox
        x={460}
        y={560}
        w={170}
        h={60}
        category="identity"
        title="Deploy Role"
        subtitle="least-priv IAM"
      />
      <ServiceBox
        x={670}
        y={560}
        w={250}
        h={60}
        category="devops"
        title="CloudFormation (CDK)"
        subtitle="Storage · Api · Frontend stacks"
      />

      <Arrow d="M 210 590 L 250 590" label="OIDC token" labelX={230} labelY={580} />
      <Arrow d="M 420 590 L 460 590" label="assume" labelX={440} labelY={580} />
      <Arrow d="M 630 590 L 670 590" label="cdk deploy" labelX={650} labelY={580} />

      {/* Legend */}
      <g transform="translate(40, 650)">
        <text
          x={0}
          y={0}
          fontSize={11}
          fontWeight={600}
          className="fill-slate-500 dark:fill-slate-400"
        >
          Legend
        </text>
        {[
          { label: 'Edge / Network', category: 'edge' },
          { label: 'Compute', category: 'compute' },
          { label: 'Storage', category: 'storage' },
          { label: 'Identity', category: 'identity' },
          { label: 'DevOps / Config', category: 'devops' },
        ].map((item, idx) => (
          <g key={item.label} transform={`translate(${75 + idx * 150}, -10)`}>
            <rect
              x={0}
              y={0}
              width={14}
              height={12}
              rx={2}
              ry={2}
              strokeWidth={1.5}
              className={
                CATEGORY_CLASS[item.category as keyof typeof CATEGORY_CLASS]
              }
            />
            <text
              x={20}
              y={10}
              fontSize={11}
              className="fill-slate-600 dark:fill-slate-300"
            >
              {item.label}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
