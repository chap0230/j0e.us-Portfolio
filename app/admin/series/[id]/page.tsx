import { EditSeriesForm } from './edit-series-form';

/**
 * `/admin/series/[id]` — edit an existing series.  See
 * `app/admin/posts/[id]/page.tsx` for the full rationale on the
 * `__placeholder` + useParams() pattern used to make dynamic admin
 * routes work under Next.js's static export.
 */
const PLACEHOLDER_ID = '__placeholder';

export const dynamicParams = false;

export function generateStaticParams(): Array<{ id: string }> {
  return [{ id: PLACEHOLDER_ID }];
}

export default function EditSeriesPage(): JSX.Element {
  return <EditSeriesForm />;
}
