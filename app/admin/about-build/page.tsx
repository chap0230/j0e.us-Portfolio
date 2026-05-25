import { AboutBuildClient } from './about-build-client';

/**
 * `/admin/about-build` — read-only page summarising the deployed
 * architecture and a rough monthly AWS cost estimate.  Intentionally
 * lives under the admin nav so the diagram + numbers stay private
 * (CloudFront paths, distribution sizes, and the auto-rebuild trigger
 * are operationally sensitive — not secret, but not for public
 * consumption either).
 *
 * The component is split into a thin server-rendered shell here and a
 * client-side body in [./about-build-client.tsx] so the admin auth
 * guard (which runs client-side after hydration) still applies.
 */
export default function AboutBuildPage(): JSX.Element {
  return <AboutBuildClient />;
}
