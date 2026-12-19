// Cloudflare sends the site's files by itself, and the 404 page for wrong addresses (static assets: see
// wrangler.jsonc, /.assetsignore, /_headers and /_redirects). This Worker answers only what plain files cannot:
// the visitor's country and byte ranges for the TV clips.

import { contentSecurityPolicy, securityHeaders } from './security-headers.mjs';

const jsonHeaders = {
    ...securityHeaders,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
};

function localResponse(request, body, status = 200, extraHeaders = {}) {
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
        status,
        headers: { ...jsonHeaders, ...extraHeaders }
    });
}

// Cloudflare answers every request for a file with the whole file, while Safari plays a clip only from a server
// that answers byte ranges. The clips are small (under 400 KB), so the range is cut here from the whole file.
async function sendFile(request, file, headers) {
    const { status, statusText } = file;
    if (status !== 200) return new Response(file.body, { status, statusText, headers });

    headers.set('accept-ranges', 'bytes');
    const [, first = '', last = ''] = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '') ?? [];
    const backwards = first && last && Number(last) < Number(first);
    // If-Range: a browser continuing an older copy gets the whole file. A weak ETag never proves it is the same.
    const copy = request.headers.get('if-range');
    const changed = copy !== null && (copy !== headers.get('etag') || copy.startsWith('W/'));
    if (request.method !== 'GET' || !(first || last) || backwards || changed) {
        return new Response(file.body, { status, statusText, headers });
    }

    const bytes = await file.arrayBuffer();
    const size = bytes.byteLength;
    // "bytes=100-" asks for everything from byte 100 on, "bytes=-100" for the last 100 bytes.
    const start = first ? Number(first) : Math.max(size - Number(last), 0);
    const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
    if (start > end) {
        headers.set('content-range', `bytes */${size}`);
        headers.delete('content-length');
        return new Response(null, { status: 416, headers });
    }
    headers.set('content-range', `bytes ${start}-${end}/${size}`);
    headers.set('content-length', String(end - start + 1));
    return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

// `fetchFile` answers a request with one of the site's files (or the 404 page).
export async function handleRequest(request, fetchFile) {
    const url = new URL(request.url);

    // Only the site's own domain is answered.
    if (url.hostname !== 'pixelmagix.shop') {
        return localResponse(request, { error: 'Not found' }, 404);
    }

    if (url.protocol === 'http:') {
        url.protocol = 'https:';
        return new Response(null, {
            status: 308,
            headers: { ...securityHeaders, location: url.toString() }
        });
    }

    if (url.pathname === '/geo.json') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return localResponse(request, { error: 'Method not allowed' }, 405, { allow: 'GET, HEAD' });
        }

        // Cloudflare metadata is trusted; caller-supplied headers/query/body are not.
        const rawCountry = typeof request.cf?.country === 'string' ? request.cf.country.trim().toUpperCase() : '';
        const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : null;
        return localResponse(request, { country });
    }

    try {
        // Redirects are passed on to the browser, not followed here.
        const file = await fetchFile(new Request(request, { redirect: 'manual' }));
        const headers = new Headers(file.headers);
        for (const [name, value] of Object.entries(securityHeaders)) {
            if (!headers.has(name)) headers.set(name, value);
        }
        const isPage = /^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(headers.get('content-type') || '');
        if (isPage && !headers.has('content-security-policy')) headers.set('content-security-policy', contentSecurityPolicy);

        return await sendFile(request, file, headers);
    } catch {
        // Never return internal errors, request headers or form data to the client.
        return localResponse(request, { error: 'Temporarily unavailable' }, 502);
    }
}

export default {
    async fetch(request, env) {
        return handleRequest(request, file => env.ASSETS.fetch(file));
    }
};
