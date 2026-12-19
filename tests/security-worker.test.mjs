import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker, { handleRequest } from '../cloudflare/geo-worker.mjs';
import { contentSecurityPolicy } from '../cloudflare/security-headers.mjs';

const noFiles = () => { throw new Error('No site file may be read for this request'); };
const requestFor = (path = '/', init = {}, country) => {
    const request = new Request(`https://pixelmagix.shop${path}`, init);
    if (country !== undefined) Object.defineProperty(request, 'cf', { value: { country } });
    return request;
};

test('HTTP redirects to the same HTTPS path and query without reading any file', async () => {
    const response = await handleRequest(new Request('http://pixelmagix.shop/path?q=a%20b'), noFiles);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), 'https://pixelmagix.shop/path?q=a%20b');
    assert.equal(await response.text(), '');
});

test('unexpected hosts cannot turn the Worker into a proxy or redirector', async () => {
    for (const host of ['evil.example', 'pixelmagix.shop.evil.example', 'www.pixelmagix.shop']) {
        const response = await handleRequest(new Request(`https://${host}/`), noFiles);
        assert.equal(response.status, 404);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('location'), null);
    }
});

test('geo retains GB and other countries, returning no identifying metadata', async () => {
    for (const [country, expected] of [[' gb ', 'GB'], ['RO', 'RO'], ['US', 'US']]) {
        const response = await handleRequest(requestFor('/geo.json', {}, country), noFiles);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { country: expected });
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(response.headers.get('access-control-allow-origin'), null);
    }
});

test('geo rejects malformed metadata and ignores caller-controlled country inputs', async () => {
    for (const country of [undefined, null, 123, '', 'GB<script>', 'USA', 'G\r\nB', '<>']) {
        const request = requestFor('/geo.json?country=GB', {
            headers: { 'CF-IPCountry': 'GB', 'X-Country': 'GB' }
        }, country);
        const response = await handleRequest(request, noFiles);
        assert.deepEqual(await response.json(), { country: null });
    }
});

test('geo HEAD has the same metadata headers and an empty body', async () => {
    const response = await handleRequest(requestFor('/geo.json', { method: 'HEAD' }, 'GB'), noFiles);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(await response.text(), '');
});

test('geo does not accept writes or expose CORS access on unsupported methods', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
        const response = await handleRequest(requestFor('/geo.json', { method }, 'GB'), noFiles);
        assert.equal(response.status, 405);
        assert.equal(response.headers.get('allow'), 'GET, HEAD');
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('access-control-allow-origin'), null);
        assert.deepEqual(await response.json(), { error: 'Method not allowed' });
    }
});

test('a page keeps its body, validators and caching while gaining the defenses', async () => {
    const request = requestFor('/o-pagina');
    const response = await handleRequest(request, async forwarded => {
        assert.equal(forwarded.url, request.url);
        assert.equal(forwarded.redirect, 'manual');
        return new Response('<h1>Existing page</h1>', {
            headers: { 'content-type': 'text/html; charset=utf-8', etag: '"original"', 'cache-control': 'max-age=600' }
        });
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '<h1>Existing page</h1>');
    assert.equal(response.headers.get('etag'), '"original"');
    assert.equal(response.headers.get('cache-control'), 'max-age=600');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(response.headers.get('permissions-policy'), /camera=\(\)/);
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=86400');
    assert.equal(response.headers.get('content-security-policy'), contentSecurityPolicy);
});

test('binary assets stream unchanged and keep cache/content headers', async () => {
    const bytes = new Uint8Array([0, 255, 10, 33, 127]);
    const response = await handleRequest(requestFor('/background.webp'), async () => new Response(bytes, {
        headers: { 'content-type': 'image/webp', 'content-length': '5', 'cache-control': 'max-age=600' }
    }));
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
    assert.equal(response.headers.get('content-length'), '5');
    assert.equal(response.headers.get('cache-control'), 'max-age=600');
    assert.equal(response.headers.get('content-security-policy'), null);
});

test('redirects are passed on without following them or changing their destination', async () => {
    let calls = 0;
    const response = await handleRequest(requestFor('/legacy'), async request => {
        calls += 1;
        assert.equal(request.redirect, 'manual');
        return new Response(null, { status: 301, headers: { location: '/new-location' } });
    });
    assert.equal(calls, 1);
    assert.equal(response.status, 301);
    assert.equal(response.headers.get('location'), '/new-location');
});

test('HEAD and conditional 304 answers keep their empty bodies and validators', async () => {
    for (const [method, status] of [['HEAD', 200], ['GET', 304]]) {
        const response = await handleRequest(requestFor('/style.css', {
            method, headers: { 'if-none-match': '"v1"' }
        }), async request => {
            assert.equal(request.method, method);
            assert.equal(request.headers.get('if-none-match'), '"v1"');
            return new Response(null, { status, headers: { etag: '"v1"' } });
        });
        assert.equal(response.status, status);
        assert.equal(response.headers.get('etag'), '"v1"');
        assert.equal(await response.text(), '');
    }
});

test('defenses a file already carries from _headers are kept, not doubled', async () => {
    const response = await handleRequest(requestFor('/'), async () => new Response('page', {
        headers: {
            'content-type': 'text/html',
            'strict-transport-security': 'max-age=31536000',
            'content-security-policy': contentSecurityPolicy
        }
    }));
    assert.equal(response.headers.get('strict-transport-security'), 'max-age=31536000');
    assert.equal(response.headers.get('content-security-policy'), contentSecurityPolicy);
});

test('a missing clip gets the 404 page, with its status, even when a range is asked for', async () => {
    const response = await handleRequest(requestFor('/video/lipsa.mp4', { headers: { range: 'bytes=0-1' } }), async () => new Response('<h1>404</h1>', {
        status: 404,
        headers: { 'content-type': 'text/html; charset=utf-8' }
    }));
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '<h1>404</h1>');
    assert.equal(response.headers.get('accept-ranges'), null);
});

test('the published Worker reads the files from Cloudflare (ASSETS), never from another server', async t => {
    t.mock.method(globalThis, 'fetch', () => { throw new Error('no other server may be asked'); });
    const response = await worker.fetch(requestFor('/o-pagina'), { ASSETS: { fetch: async () => new Response('din Cloudflare') } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'din Cloudflare');
});

test('failures return a generic non-cacheable response without error details', async () => {
    const response = await handleRequest(requestFor('/'), async () => { throw new Error('private internal error'); });
    assert.equal(response.status, 502);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { error: 'Temporarily unavailable' });
});

// --- The TV clips: Safari plays a video only from a server that answers byte ranges -----------------------
const clip = Uint8Array.from({ length: 1000 }, (_, index) => index % 251);
const askClip = (headers = {}, method = 'GET') => handleRequest(
    requestFor('/video/tv-sport-960.mp4', { method, headers }),
    async () => new Response(method === 'HEAD' ? null : clip, {
        headers: { 'content-type': 'video/mp4', 'content-length': '1000', etag: '"clip"', 'cache-control': 'max-age=14400' }
    })
);
const bytesOf = async response => new Uint8Array(await response.arrayBuffer());

test('a clip answers the byte ranges a browser asks for', async () => {
    for (const [range, start, end] of [['bytes=0-1', 0, 1], ['bytes=100-299', 100, 299], ['bytes=990-', 990, 999], ['bytes=-10', 990, 999], ['bytes=900-5000', 900, 999], ['bytes=-5000', 0, 999]]) {
        const response = await askClip({ range });
        assert.equal(response.status, 206, range);
        assert.equal(response.headers.get('content-range'), `bytes ${start}-${end}/1000`, range);
        assert.equal(response.headers.get('content-length'), String(end - start + 1), range);
        assert.deepEqual(await bytesOf(response), clip.slice(start, end + 1), range);
        assert.equal(response.headers.get('content-type'), 'video/mp4', range);
        assert.equal(response.headers.get('etag'), '"clip"', range);
        assert.equal(response.headers.get('cache-control'), 'max-age=14400', range);
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff', range);
    }
});

test('a range outside the clip is refused, with the clip\'s real size', async () => {
    for (const range of ['bytes=1000-', 'bytes=2000-3000', 'bytes=-0']) {
        const response = await askClip({ range });
        assert.equal(response.status, 416, range);
        assert.equal(response.headers.get('content-range'), 'bytes */1000', range);
        assert.equal((await bytesOf(response)).length, 0, range);
    }
});

test('without a usable range the whole clip is sent, and ranges are offered', async () => {
    for (const headers of [{}, { range: 'bytes=5-2' }, { range: 'bytes=-' }, { range: 'items=0-1' }, { range: 'bytes=0-1,5-6' }]) {
        const response = await askClip(headers);
        assert.equal(response.status, 200, headers.range);
        assert.equal(response.headers.get('accept-ranges'), 'bytes', headers.range);
        assert.equal(response.headers.get('content-range'), null, headers.range);
        assert.deepEqual(await bytesOf(response), clip, headers.range);
    }
    const head = await askClip({ range: 'bytes=0-1' }, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('accept-ranges'), 'bytes');
});

test('a resumed clip is sent whole when it has changed since the first part', async () => {
    assert.equal((await askClip({ range: 'bytes=0-1', 'if-range': '"clip"' })).status, 206);
    for (const before of ['"older"', 'W/"clip"', 'Tue, 17 Nov 2026 14:48:40 GMT']) {
        const response = await askClip({ range: 'bytes=0-1', 'if-range': before });
        assert.equal(response.status, 200, before);
        assert.deepEqual(await bytesOf(response), clip, before);
    }
});

// --- The pages' Content Security Policy --------------------------------------------------------------------
const policy = new Map(contentSecurityPolicy.split('; ').map(value => {
    const [name, ...sources] = value.split(' ');
    return [name, sources];
}));

test('the policy allows the site\'s own files and only what the two trackers need', () => {
    assert.deepEqual(policy.get('default-src'), ["'self'"]);
    assert.deepEqual(policy.get('script-src'), ["'self'", 'https://connect.facebook.net', 'https://www.googletagmanager.com']);
    assert.deepEqual(policy.get('img-src'), ["'self'", 'data:', 'https://www.facebook.com', 'https://www.googletagmanager.com', 'https://*.google-analytics.com']);
    assert.deepEqual(policy.get('connect-src'), ["'self'", 'https://www.facebook.com', 'https://www.googletagmanager.com', 'https://*.google-analytics.com', 'https://analytics.google.com', 'https://*.analytics.google.com']);
    assert.deepEqual(policy.get('font-src'), ["'self'"]);
    assert.deepEqual(policy.get('frame-src'), ["'none'"]);
    assert.deepEqual(policy.get('style-src'), ["'self'", "'unsafe-inline'"]);
});

test('the policy blocks inline and injected code', () => {
    assert.ok(!policy.get('script-src').some(source => source.startsWith("'unsafe")), 'no unsafe-inline/eval for scripts');
    assert.ok(!policy.get('script-src').includes('*') && !policy.get('script-src').includes('https:'), 'no wildcard script hosts');
    for (const name of ['script-src-attr', 'frame-ancestors', 'form-action', 'object-src', 'base-uri', 'worker-src']) {
        assert.deepEqual(policy.get(name), ["'none'"], name);
    }
});
