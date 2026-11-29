// Hotlink protection for /uploads/media. A file is only served when the
// browser says the request comes from one of our own sites:
//   - the same host the file is served from
//   - APP_DOMAIN and any subdomain of it
//   - hosts in ALLOWED_ORIGINS
// Requests with no Referer/Origin (typed URL, other sites that strip the
// referrer) are refused. Note this stops browser-based hotlinking; a non-browser
// client can forge headers, so it is not a substitute for auth on private files.

const hostOf = (value) => {
  try { return new URL(value).hostname.toLowerCase(); } catch (_) { return null; }
};

// Link-preview / search crawlers fetch og:image with no Referer. Let them read
// images only (never videos) so share cards and search results show the picture.
const CRAWLER_UA = /facebookexternalhit|facebot|twitterbot|whatsapp|telegrambot|linkedinbot|slackbot|discordbot|googlebot|google-inspectiontool|bingbot|pinterest|applebot|skypeuripreview/i;
const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;

const mediaGuard = (req, res, next) => {
  if (CRAWLER_UA.test(req.get('user-agent') || '') && IMAGE_EXT.test(req.path)) {
    res.setHeader('Vary', 'Referer, Origin, User-Agent');
    return next();
  }
  const source = req.get('origin') || req.get('referer');
  const host = source && hostOf(source);
  if (!host) return res.status(403).send('Forbidden');

  const appDomain = (process.env.APP_DOMAIN || '').toLowerCase();
  const ownHost = (req.hostname || '').toLowerCase();
  const configured = (process.env.ALLOWED_ORIGINS || 'http://localhost,http://localhost:3000,http://localhost:3001')
    .split(',').map((s) => hostOf(s.trim())).filter(Boolean);

  const allowed =
    host === ownHost ||
    configured.includes(host) ||
    (appDomain && (host === appDomain || host.endsWith(`.${appDomain}`)));
  if (!allowed) return res.status(403).send('Forbidden');

  // XHR media requests need CORS (only reached for allowed origins).
  if (req.get('origin')) res.setHeader('Access-Control-Allow-Origin', req.get('origin'));

  // Response depends on who asked; keep shared caches from replaying it.
  res.setHeader('Vary', 'Referer, Origin, User-Agent');
  // File names are unique (timestamp + random), so a URL's content never changes.
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  next();
};

module.exports = mediaGuard;
