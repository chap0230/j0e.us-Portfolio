'use client';

import { LAYOUTS } from '../components/layouts/registry';
import { useResolvedLayoutId } from '../components/layouts/use-resolved-layout-id';

/**
 * Client-side homepage dispatcher.
 *
 * The active layout id is resolved at runtime — `'modern'` until the
 * client hydrates, then either `?preview-layout=` is read off the URL
 * or the SiteProfile is fetched.  So the static build always emits the
 * modern composition; on the client the page re-renders with whatever
 * layout is currently live.
 *
 * Personal site content (name, bio, photo, links, projects, posts,
 * series) is the same across every layout — each `HomePage` component
 * fetches it via the existing `useSiteProfile()` hook and `apiClient`,
 * differing only in arrangement and visual treatment.
 *
 * The server-rendered shell in `./page.tsx` owns metadata + JSON-LD so
 * crawlers see the right tags regardless of which layout the visitor
 * ends up loading.
 */
export function HomePageClient(): JSX.Element {
  const layoutId = useResolvedLayoutId();
  const Layout = LAYOUTS[layoutId].HomePage;
  return <Layout />;
}
