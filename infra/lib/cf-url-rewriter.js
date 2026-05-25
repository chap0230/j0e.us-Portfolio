// CloudFront Function — runs in CloudFront Functions JS runtime 2.0.
// No CommonJS / ESM exports; declares `handler` as a bare top-level function.
//
// Dynamic-route refresh routing
// -----------------------------
// Next.js's static export only emits a `__placeholder/index.html` for
// each dynamic route — admin and public alike — because real ids /
// slugs are unknowable at build time (and would force a rebuild on
// every new piece of content).  This function intercepts every
// dynamic-route request and rewrites it to the corresponding
// placeholder so the React app mounts and fetches the entity by
// slug/id from the Content API on the client.  The result: an admin
// can publish a post and visitors see it on the public site
// immediately — no static rebuild required.
//
// Two contexts:
//   - ADMIN_ENTITIES — auth-gated editor routes under `/admin/<entity>/<id>`.
//   - PUBLIC_ENTITIES — visitor-facing detail routes under `/<entity>/<slug>`.
//
// Adding a new entity that follows this pattern? Append its top-level
// segment to the right list and ship.

var ADMIN_ENTITIES = ['posts', 'series'];
// Public dynamic routes are now empty — both blog posts and series
// are emitted as per-slug static HTML at build time:
//
//   - Blog posts use a hybrid SSG model (24-hour rule + per-post
//     admin override).  Posts that are SSG-eligible get their own
//     static HTML and serve directly; younger posts fall through to
//     `errorResponses` → /404.html, where the smart-404 router mounts
//     PostFallback and renders the post client-side.
//
//   - Series are now fully SSG'd — every series slug has its own
//     static HTML at build time with per-series OG tags + JSON-LD.
//     Series created between builds are picked up by the auto-rebuild
//     trigger on admin write (≤ 5-minute window) or by the daily cron.
//
// Rewriting either entity to a placeholder would defeat the SSG path
// (the static file would never be served).
var PUBLIC_ENTITIES = [];

// Reserved id/slug segments that must NOT be rewritten — they map to
// their own emitted index.html files.  `__placeholder` is the build's
// sentinel page.  `new` is the sibling create-new static route under
// `/admin/<entity>/new/`.
var RESERVED_ID_SEGMENTS = { __placeholder: true, new: true };

function rewriteDynamicEntity(request, prefix, entity) {
  // Caller has already verified `request.uri` starts with prefix.  Pull
  // the segment immediately after the prefix, ignore any trailing path
  // (e.g. `/admin/posts/<id>/edit` still routes to placeholder).
  var rest = request.uri.substring(prefix.length);
  var firstSlash = rest.indexOf('/');
  var slug = firstSlash === -1 ? rest : rest.substring(0, firstSlash);
  if (slug.length === 0) return false;
  if (RESERVED_ID_SEGMENTS[slug]) return false;
  request.uri = prefix + '__placeholder/index.html';
  return true;
}

function handler(event) {
  var request = event.request;
  var uri = request.uri;

  // -------------------------------------------------------------------------
  // www → apex 301 redirect
  // -------------------------------------------------------------------------
  // CloudFront accepts both the apex (e.g. `example.com`) and `www.<apex>`
  // as alternate domain names, so a Host header in either form arrives
  // here.  Detect any `www.` prefix on the Host and 301 to the same
  // path on the stripped-prefix hostname so the apex is the canonical
  // origin (one URL per page for Google + Bing).
  //
  // Generic stripping works for any fork — we don't hardcode the apex.
  // -------------------------------------------------------------------------
  var hostHeader = request.headers.host;
  var host = hostHeader && hostHeader.value ? hostHeader.value : '';
  if (host.indexOf('www.') === 0) {
    var apexHost = host.substring(4);
    var redirectUrl = 'https://' + apexHost + uri;
    var qsPairs = [];
    for (var qsKey in request.querystring) {
      if (Object.prototype.hasOwnProperty.call(request.querystring, qsKey)) {
        var qsEntry = request.querystring[qsKey];
        if (qsEntry.multiValue) {
          for (var mi = 0; mi < qsEntry.multiValue.length; mi++) {
            qsPairs.push(qsKey + '=' + qsEntry.multiValue[mi].value);
          }
        } else {
          qsPairs.push(qsKey + '=' + qsEntry.value);
        }
      }
    }
    if (qsPairs.length > 0) {
      redirectUrl += '?' + qsPairs.join('&');
    }
    return {
      statusCode: 301,
      statusDescription: 'Moved Permanently',
      headers: {
        location: { value: redirectUrl },
      },
    };
  }

  // Pass through files with extensions and /api/* paths unchanged.
  if (uri.includes('.') || uri.startsWith('/api/')) {
    return request;
  }

  // Admin dynamic routes: `/admin/<entity>/<id>(/...)?`.
  if (uri.indexOf('/admin/') === 0) {
    var afterAdmin = uri.substring('/admin/'.length);
    var slashIdx = afterAdmin.indexOf('/');
    if (slashIdx > 0) {
      var adminEntity = afterAdmin.substring(0, slashIdx);
      if (ADMIN_ENTITIES.indexOf(adminEntity) !== -1) {
        if (rewriteDynamicEntity(request, '/admin/' + adminEntity + '/', adminEntity)) {
          return request;
        }
      }
    }
  } else {
    // Public dynamic routes: `/<entity>/<slug>(/...)?`.
    for (var i = 0; i < PUBLIC_ENTITIES.length; i++) {
      var pubEntity = PUBLIC_ENTITIES[i];
      var pubPrefix = '/' + pubEntity + '/';
      if (uri.indexOf(pubPrefix) === 0) {
        if (rewriteDynamicEntity(request, pubPrefix, pubEntity)) {
          return request;
        }
        // List page (`/blog/` / `/series/`) or `/blog/__placeholder/`
        // — fall through to the default clean-URL rule below.
        break;
      }
    }
  }

  // Default: append /index.html for directory-style routes.
  if (uri.endsWith('/')) {
    request.uri = uri + 'index.html';
  } else {
    request.uri = uri + '/index.html';
  }

  return request;
}
