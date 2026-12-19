// Cloudflare serves the site straight from this folder. These tests read the four files that decide how:
// .assetsignore (which files may leave the folder), _headers, _redirects and cloudflare/wrangler.jsonc.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handleRequest } from '../cloudflare/geo-worker.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const readJsonc = path => JSON.parse(read(path).replace(/^\s*\/\/.*$/gm, ''));
const git = (...args) => execFileSync('git', [...args, '-z'], { cwd: fileURLToPath(root), encoding: 'utf8' }).split('\0').filter(Boolean);

// Git reads .assetsignore by the same rules as Cloudflare's tool (the .gitignore format).
const tracked = () => git('ls-files');
const published = () => {
    const held = new Set(git('ls-files', '-c', '-i', '-X', '.assetsignore'));
    return tracked().filter(path => !held.has(path));
};
const pages = () => published().filter(path => path.endsWith('.html') && path !== '404.html');
const addressOf = page => `/${page.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;

// How Cloudflare applies _headers: every rule whose pattern matches counts, and a header set by two rules is
// joined with a comma (which would break Cache-Control).
const matches = (pattern, path) => new RegExp(`^${pattern.split('*').map(part => part.replace(/[.?+^$()[\]{}|\\]/g, '\\$&')).join('.*')}$`).test(path);
function headersFor(path) {
    const headers = new Headers();
    let applies = false;
    for (const line of read('_headers').split('\n').filter(text => text.trim() && !text.startsWith('#'))) {
        if (/^\S/.test(line)) { applies = matches(line.trim(), path); continue; }
        const [, name, value] = /^\s+([^:]+):\s*(.*)$/.exec(line);
        if (applies) headers.append(name, value.trim());
    }
    return headers;
}

test('Cloudflare gets every file of the site and nothing else from this folder', () => {
    const internal = /^(tests\/|cloudflare\/|[._][^/]+$|CNAME$|[^/]+\.md$)/;
    assert.deepEqual(published(), tracked().filter(path => !internal.test(path)));
    // Files git does not track (plans, design originals, screenshots) must never match the list.
    assert.deepEqual(git('ls-files', '-o', '-X', '.assetsignore'), []);
});

test('the files Cloudflare reads line by line keep plain line endings on every computer', () => {
    for (const path of ['.assetsignore', '_headers', '_redirects']) {
        assert.ok(!read(path).includes('\r'), path);
        assert.match(execFileSync('git', ['check-attr', 'eol', '--', path], { cwd: fileURLToPath(root), encoding: 'utf8' }), /eol: lf/, path);
    }
});

test('files sent without the Worker carry the same protection as the Worker\'s own answers', async () => {
    const fromWorker = (await handleRequest(new Request('https://pixelmagix.shop/'), async () => new Response('page', {
        headers: { 'content-type': 'text/html; charset=utf-8' }
    }))).headers;
    const names = ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy'];
    for (const path of ['/', '/style.css', '/img/icons.svg', '/o-pagina-care-nu-exista']) {
        for (const name of names) {
            assert.ok(fromWorker.get(name), name);
            assert.equal(headersFor(path).get(name), fromWorker.get(name), `${path} ${name}`);
        }
    }
    assert.ok(read('_headers').split('\n').every(line => line.length <= 2000), 'Cloudflare drops longer lines');
});

test('browsers keep pages for 10 minutes and the files they use for 4 hours', () => {
    for (const page of pages()) {
        assert.equal(headersFor(`/${page}`).get('cache-control'), 'max-age=600', page);
        assert.equal(headersFor(addressOf(page)).get('cache-control'), 'max-age=600', addressOf(page));
    }
    assert.equal(headersFor('/sitemap.xml').get('cache-control'), 'max-age=600');
    const used = published().filter(path => path.includes('/') || ['style.css', 'script.js', 'favicon.ico', 'apple-touch-icon.png', 'robots.txt'].includes(path));
    assert.ok(used.length > 50, `${used.length} files`);
    for (const path of used) assert.equal(headersFor(`/${path}`).get('cache-control'), 'max-age=14400', path);
});

test('pages say they are UTF-8, so the diacritics survive in link previews too', () => {
    // Cloudflare itself sends only "text/html"; browsers also read the <meta> tag, other programs may not.
    for (const address of pages().flatMap(page => [`/${page}`, addressOf(page)])) {
        assert.equal(headersFor(address).get('content-type'), 'text/html; charset=utf-8', address);
    }
});

test('an address ending in .html answers directly instead of redirecting', () => {
    // Cloudflare would send /pagina.html to /pagina; the links, the sitemap and Google use the .html address.
    const rules = read('_redirects').split('\n').filter(line => line.trim() && !line.startsWith('#')).map(line => line.trim().split(/\s+/));
    assert.ok(pages().length >= 2, 'the home page and the privacy page');
    assert.deepEqual(rules.sort(), pages().map(page => [`/${page}`, addressOf(page), '200']).sort());
});

test('only the country lookup and the clips need the Worker, so the pages never depend on its daily limit', () => {
    const { assets } = readJsonc('cloudflare/wrangler.jsonc');
    const needsWorker = path => assets.run_worker_first.some(pattern => matches(pattern, path));
    assert.ok(needsWorker('/geo.json'));
    for (const path of published()) assert.equal(needsWorker(`/${path}`), path.endsWith('.mp4'), path);
});

test('the Worker publishes this folder, with the 404 page for wrong addresses, on the main domain only', () => {
    const config = readJsonc('cloudflare/wrangler.jsonc');
    const folder = new URL(`${config.assets.directory.replace(/\/?$/, '/')}`, new URL('cloudflare/', root));
    assert.equal(folder.href, root.href);
    assert.equal(config.assets.binding, 'ASSETS');
    assert.equal(config.assets.not_found_handling, '404-page');
    assert.ok(existsSync(new URL('404.html', root)));
    assert.deepEqual(config.routes.map(route => route.pattern), ['pixelmagix.shop/*']);
    assert.deepEqual([config.workers_dev, config.preview_urls], [false, false], 'no second public address');
    assert.deepEqual(readJsonc('cloudflare/wrangler.example.jsonc'), config, 'the example copy says the same');
});

test('the main file of each Worker exports only what Cloudflare can run', async () => {
    // Its engine refuses to start a Worker whose main file also exports plain values, such as a text.
    for (const config of ['cloudflare/wrangler.jsonc', 'cloudflare/wrangler.www.jsonc']) {
        const { main } = readJsonc(config);
        for (const [name, value] of Object.entries(await import(`../cloudflare/${main}`))) {
            assert.ok(typeof value === 'function' || typeof value.fetch === 'function', `${main} exports ${name}`);
        }
    }
});

test('www sends every address to the same one on the main domain, for good', async () => {
    const { default: wwwWorker } = await import('../cloudflare/www-worker.mjs');
    for (const [from, to] of [
        ['https://www.pixelmagix.shop/', 'https://pixelmagix.shop/'],
        ['http://www.pixelmagix.shop/politica-de-confidentialitate.html', 'https://pixelmagix.shop/politica-de-confidentialitate.html'],
        ['https://www.pixelmagix.shop/?utm_source=fb&utm_campaign=it%201', 'https://pixelmagix.shop/?utm_source=fb&utm_campaign=it%201'],
        ['https://www.pixelmagix.shop//evil.example/a', 'https://pixelmagix.shop//evil.example/a']
    ]) {
        const response = await wwwWorker.fetch(new Request(from));
        assert.equal(response.status, 301, from);
        assert.equal(response.headers.get('location'), to);
    }
    const config = readJsonc('cloudflare/wrangler.www.jsonc');
    assert.deepEqual(config.routes.map(route => route.pattern), ['www.pixelmagix.shop/*']);
    assert.deepEqual([config.workers_dev, config.preview_urls], [false, false]);
});
