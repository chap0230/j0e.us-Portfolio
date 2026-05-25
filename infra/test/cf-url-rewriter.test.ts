/**
 * Unit tests for the CloudFront Function URL rewriter.
 *
 * The rewriter runs in CloudFront Functions JS runtime 2.0 — a constrained
 * JavaScript environment that does not support CommonJS or ES module exports.
 * The source file therefore declares `handler` as a bare top-level function.
 *
 * To test it from Node, we read the source and evaluate it inside a `vm`
 * context, then extract the `handler` symbol from that context.
 *
 * Requirements: 11.1
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';

const source = fs.readFileSync(
  path.join(__dirname, '..', 'lib', 'cf-url-rewriter.js'),
  'utf8',
);

type CfHeaderValue = { value: string };
type CfQueryEntry = {
  value: string;
  multiValue?: Array<{ value: string }>;
};
type CfRequest = {
  uri: string;
  headers?: Record<string, CfHeaderValue>;
  querystring?: Record<string, CfQueryEntry>;
};
type CfResponse = {
  statusCode: number;
  statusDescription?: string;
  headers?: Record<string, CfHeaderValue>;
};
type CfEvent = { request: CfRequest };
type CfHandler = (event: CfEvent) => CfRequest | CfResponse;

const sandbox: { handler?: CfHandler } = {};
vm.createContext(sandbox);
vm.runInContext(source, sandbox);

const handler = sandbox.handler as CfHandler;

const DEFAULT_HOST = 'example.com';

function invoke(
  uri: string,
  options: {
    host?: string;
    querystring?: Record<string, CfQueryEntry>;
  } = {},
): CfRequest | CfResponse {
  return handler({
    request: {
      uri,
      headers: { host: { value: options.host ?? DEFAULT_HOST } },
      querystring: options.querystring ?? {},
    },
  });
}

function rewrite(uri: string): string {
  const result = invoke(uri) as CfRequest;
  return result.uri;
}

function isResponse(value: CfRequest | CfResponse): value is CfResponse {
  return typeof (value as CfResponse).statusCode === 'number';
}

describe('CloudFront Function URL rewriter', () => {
  it('exposes a top-level handler function (CF Functions JS runtime 2.0 contract)', () => {
    expect(typeof handler).toBe('function');
  });

  describe('www → apex 301 redirect', () => {
    it('redirects www.<apex> to <apex> with HTTP 301', () => {
      const result = invoke('/', { host: 'www.example.com' });
      expect(isResponse(result)).toBe(true);
      if (!isResponse(result)) return;
      expect(result.statusCode).toBe(301);
      expect(result.headers?.location?.value).toBe('https://example.com/');
    });

    it('preserves the requested path on the redirect', () => {
      const result = invoke('/blog/some-post/', { host: 'www.example.com' });
      expect(isResponse(result)).toBe(true);
      if (!isResponse(result)) return;
      expect(result.headers?.location?.value).toBe(
        'https://example.com/blog/some-post/',
      );
    });

    it('preserves the querystring on the redirect', () => {
      const result = invoke('/', {
        host: 'www.example.com',
        querystring: { 'preview-layout': { value: 'cyber' } },
      });
      expect(isResponse(result)).toBe(true);
      if (!isResponse(result)) return;
      expect(result.headers?.location?.value).toBe(
        'https://example.com/?preview-layout=cyber',
      );
    });

    it('does NOT redirect when the Host is already the apex', () => {
      const result = invoke('/blog/', { host: 'example.com' });
      expect(isResponse(result)).toBe(false);
      expect((result as CfRequest).uri).toBe('/blog/index.html');
    });

    it('strips ANY www. prefix without hardcoding the apex (fork-friendly)', () => {
      const result = invoke('/', { host: 'www.example.com' });
      expect(isResponse(result)).toBe(true);
      if (!isResponse(result)) return;
      expect(result.headers?.location?.value).toBe('https://example.com/');
    });
  });

  describe('pass-through behaviour', () => {
    it('passes through requests with a file extension unchanged', () => {
      expect(rewrite('/index.html')).toBe('/index.html');
      expect(rewrite('/_next/static/chunks/main.js')).toBe('/_next/static/chunks/main.js');
      expect(rewrite('/favicon.ico')).toBe('/favicon.ico');
      expect(rewrite('/assets/photo.png')).toBe('/assets/photo.png');
      expect(rewrite('/feed.xml')).toBe('/feed.xml');
    });

    it('passes through /api/* paths unchanged', () => {
      expect(rewrite('/api/posts')).toBe('/api/posts');
      expect(rewrite('/api/posts/my-slug')).toBe('/api/posts/my-slug');
      expect(rewrite('/api/admin/posts')).toBe('/api/admin/posts');
    });
  });

  describe('directory-style routes', () => {
    it('appends index.html when the URI ends with a slash', () => {
      expect(rewrite('/')).toBe('/index.html');
      expect(rewrite('/blog/')).toBe('/blog/index.html');
      expect(rewrite('/admin/posts/')).toBe('/admin/posts/index.html');
    });
  });

  describe('clean URLs', () => {
    it('appends /index.html to clean URLs without trailing slash', () => {
      expect(rewrite('/blog')).toBe('/blog/index.html');
      expect(rewrite('/blog/my-post-slug')).toBe('/blog/my-post-slug/index.html');
      expect(rewrite('/admin')).toBe('/admin/index.html');
      expect(rewrite('/admin/posts/new')).toBe('/admin/posts/new/index.html');
    });
  });

  // -------------------------------------------------------------------------
  // Audit finding 3.1 — admin dynamic-route refresh
  //
  // The Next.js static export only emits
  //   out/admin/posts/__placeholder/index.html
  // for the `/admin/posts/[id]` dynamic route.  Direct hits / refreshes on
  // `/admin/posts/<real-id>/` would otherwise resolve to a missing S3
  // object (403 AccessDenied → CloudFront 403 XML page).  The rewriter
  // detects any non-placeholder id segment under `/admin/posts/` and
  // rewrites the URI to the placeholder's static page; the React page
  // mounts and reads the id from `useParams()` client-side.
  // -------------------------------------------------------------------------
  describe('admin dynamic-route rewrite (audit finding 3.1)', () => {
    it('rewrites /admin/posts/<id> to the placeholder index.html', () => {
      expect(rewrite('/admin/posts/abc')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
    });

    it('rewrites /admin/posts/<id>/ (trailing slash) to the placeholder index.html', () => {
      expect(rewrite('/admin/posts/abc/')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
    });

    it('rewrites a UUID-shaped id to the placeholder index.html', () => {
      expect(
        rewrite('/admin/posts/550e8400-e29b-41d4-a716-446655440000'),
      ).toBe('/admin/posts/__placeholder/index.html');
    });

    it('rewrites ids that contain dashes', () => {
      expect(rewrite('/admin/posts/some-id-with-dashes')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
    });

    it('rewrites deeper sub-paths under /admin/posts/<id>/', () => {
      // Future-proofing: even if a sub-route appears under
      // /admin/posts/<id>/ later, it should still resolve via the
      // placeholder's static page so the client-side router can decide.
      expect(rewrite('/admin/posts/abc/edit')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
    });

    it('does NOT rewrite the placeholder itself (it falls through to the standard rule)', () => {
      // `/admin/posts/__placeholder` is the actual emitted page; let the
      // standard clean-URL rule append /index.html so the rewriter does
      // not become a no-op masking a routing bug.
      expect(rewrite('/admin/posts/__placeholder')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
      expect(rewrite('/admin/posts/__placeholder/')).toBe(
        '/admin/posts/__placeholder/index.html',
      );
    });

    it('does NOT rewrite /admin/posts (the index of the dashboard list)', () => {
      // No id segment — preserves the dashboard's own static page.
      expect(rewrite('/admin/posts')).toBe('/admin/posts/index.html');
    });

    it('does NOT rewrite /admin/posts/ (trailing-slash dashboard variant)', () => {
      expect(rewrite('/admin/posts/')).toBe('/admin/posts/index.html');
    });

    it('does NOT rewrite /admin/posts/new (the static "new post" page)', () => {
      // `new` is the sibling static route under `app/admin/posts/new/` —
      // Next.js emits `out/admin/posts/new/index.html` and the rewriter
      // explicitly excludes that segment.  See lib/cf-url-rewriter.js for
      // the exclusion list.
      expect(rewrite('/admin/posts/new')).toBe('/admin/posts/new/index.html');
      expect(rewrite('/admin/posts/new/')).toBe('/admin/posts/new/index.html');
    });
  });
});
