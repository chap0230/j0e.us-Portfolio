import { HeroSection } from '../../sections/hero';
import { ProjectsSection } from '../../sections/projects';
import { SeriesHighlightSection } from '../../sections/series-highlight';
import { WritingSection } from '../../sections/writing';

/**
 * `modern` layout — the original site composition.  Centered hero with
 * photo above projects/writing/series.  Inherits the default
 * (slate + Inter-style sans) theme tokens defined in `:root` of
 * `app/globals.css`.
 */
export function ModernHomePage(): JSX.Element {
  return (
    <>
      <HeroSection />
      <ProjectsSection />
      <WritingSection />
      <SeriesHighlightSection />
    </>
  );
}

export default ModernHomePage;
