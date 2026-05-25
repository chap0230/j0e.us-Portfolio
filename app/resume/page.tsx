import type { Metadata } from 'next';

import { ResumeContent } from './resume-content';
import { SITE_OWNER } from '../../src/lib/site-config';

export const metadata: Metadata = {
  title: 'Resume',
  description: `Resume — ${SITE_OWNER.name}.`,
};

export default function ResumePage(): JSX.Element {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <ResumeContent />
    </main>
  );
}
