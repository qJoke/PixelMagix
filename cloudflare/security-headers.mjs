// The protections every answer of the site carries. The Worker puts them on its own answers; Cloudflare puts the
// same ones, from /_headers, on the files it sends by itself (tests/hosting.test.mjs compares the two).
// They sit in a file of their own because the Worker's main file may export only functions.

// Content Security Policy for the HTML pages. Keep it in sync with what index.html and js/ load.
// The site loads its own files, plus Meta Pixel and Google Analytics 4 (js/trackers.js), and those only
// after the visitor's consent. Inline styles stay allowed; inline or injected scripts never are.
const META_SCRIPT = 'https://connect.facebook.net';
const META_EVENTS = 'https://www.facebook.com';
const GOOGLE_TAG = 'https://www.googletagmanager.com';
const GA_COLLECT = 'https://*.google-analytics.com';

export const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    `script-src 'self' ${META_SCRIPT} ${GOOGLE_TAG}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    `img-src 'self' data: ${META_EVENTS} ${GOOGLE_TAG} ${GA_COLLECT}`,
    `connect-src 'self' ${META_EVENTS} ${GOOGLE_TAG} ${GA_COLLECT} https://analytics.google.com https://*.analytics.google.com`,
    "frame-src 'none'",
    "worker-src 'none'",
    'upgrade-insecure-requests'
].join('; ');

export const securityHeaders = {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // Start with one day on the verified HTTPS apex. No subdomain/preload claim.
    'strict-transport-security': 'max-age=86400'
};
