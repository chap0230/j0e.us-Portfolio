/**
 * `<JsonLd>` — minimal helper to embed schema.org structured data as a
 * `<script type="application/ld+json">` tag in a page's HTML.
 *
 * Google, Bing, and other search engines use these blocks to populate
 * rich results (knowledge panel, article snippet with headline image
 * and byline, breadcrumb trail in result listings).  Schema docs:
 * https://schema.org/docs/full.html.
 *
 * Always render this from a Server Component (or a Client Component
 * whose initial render is part of Next.js's static export output) so
 * the JSON-LD is present in the served HTML, not added by JS — many
 * crawlers don't run JS, and even those that do prefer in-HTML
 * structured data.
 */

interface JsonLdProps {
  /**
   * Schema.org object (or array of objects) to serialise.  Use one of
   * the builder helpers in `./schemas.ts` to construct this so the
   * `@context` / `@type` shapes stay consistent.
   */
  data: object | object[];
}

export function JsonLd({ data }: JsonLdProps): JSX.Element {
  return (
    <script
      type="application/ld+json"
      // JSON.stringify always emits safe characters for HTML script
      // bodies (no `<`, no `&`) when the input is a plain object tree
      // of strings/numbers/arrays — schema.org structured data is
      // exactly that.  Still, escape the closing tag defensively in
      // case a content field ever contains `</script>`.
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replace(/</g, '\\u003c'),
      }}
    />
  );
}
