import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lightUp } from '../js/photo-light.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

function classList() {
    const names = new Set();
    return {
        add: name => names.add(name),
        remove: (...gone) => gone.forEach(name => names.delete(name)),
        contains: name => names.has(name)
    };
}

// An animation the test finishes (or cancels) by hand.
function fakeAnimation() {
    const animation = {};
    animation.finished = new Promise((resolve, reject) => Object.assign(animation, { finish: resolve, cancel: reject }));
    return animation;
}

// A photo inside its card, and a document that hands out recording elements.
function setup() {
    const parent = {
        inserted: [],
        insertBefore(node, before) {
            this.inserted.push({ node, before });
            return node;
        }
    };
    const settling = fakeAnimation();
    const lifting = fakeAnimation();
    const img = { parentNode: parent, nextSibling: 'scrim', classList: classList(), getAnimations: () => [settling] };
    const doc = {
        createElement: tag => ({
            tag,
            className: '',
            classList: classList(),
            attributes: {},
            setAttribute(name, value) { this.attributes[name] = value; },
            getAnimations: () => [lifting],
            remove() { this.removed = true; }
        })
    };
    return { parent, img, doc, settling, lifting };
}

test('a decorative veil lies right over the photo in the same task, before its card is first painted', () => {
    const { parent, img, doc } = setup();
    lightUp(img, { doc, ready: () => new Promise(() => {}) });
    const [{ node: veil, before }] = parent.inserted;
    assert.equal(before, 'scrim', 'placed right after the photo, under anything that sits on top of it');
    assert.equal(veil.className, 'photo-veil');
    assert.equal(veil.attributes['aria-hidden'], 'true');
    assert.equal(veil.classList.contains('is-lifting'), false, 'it waits for the photo');
    assert.equal(img.classList.contains('is-veiled'), true);
});

test('once the photo is decoded the veil lifts, the photo settles, and then nothing is left behind', async () => {
    const { parent, img, doc, settling, lifting } = setup();
    const done = lightUp(img, { doc, ready: async () => true });
    const veil = parent.inserted[0].node;
    await settle();
    assert.equal(veil.classList.contains('is-lifting'), true);
    assert.equal(img.classList.contains('is-settling'), true);
    assert.equal(img.classList.contains('is-veiled'), false);
    lifting.finish();
    await settle();
    assert.equal(veil.removed, undefined, 'the photo is still settling');
    settling.finish();
    await done;
    assert.equal(veil.removed, true);
    assert.equal(img.classList.contains('is-settling'), false);
});

test('a photo that is not ready in time is simply shown', async () => {
    const { parent, img, doc } = setup();
    await lightUp(img, { doc, ready: async () => false });
    assert.equal(parent.inserted[0].node.removed, true);
    assert.equal(img.classList.contains('is-veiled'), false);
});

test('a problem never leaves the photo covered or dark', async () => {
    const failed = setup();
    await lightUp(failed.img, { doc: failed.doc, ready: () => Promise.reject(new Error('decode')) });
    assert.equal(failed.parent.inserted[0].node.removed, true);
    assert.equal(failed.img.classList.contains('is-veiled'), false);

    const cancelled = setup();
    const done = lightUp(cancelled.img, { doc: cancelled.doc, ready: async () => true });
    await settle();
    cancelled.lifting.cancel(new Error('cancelled'));
    cancelled.settling.cancel(new Error('cancelled'));
    await done;
    assert.equal(cancelled.parent.inserted[0].node.removed, true);

    // An old browser cannot say when an animation ends.
    const oldBrowser = setup();
    const { createElement } = oldBrowser.doc;
    oldBrowser.doc.createElement = tag => ({ ...createElement(tag), getAnimations: undefined });
    delete oldBrowser.img.getAnimations;
    await lightUp(oldBrowser.img, { doc: oldBrowser.doc, ready: async () => true });
    assert.equal(oldBrowser.parent.inserted[0].node.removed, true);
});

test('a photo that is not in the page is left alone', async () => {
    const { doc } = setup();
    await lightUp({ parentNode: null }, { doc });
    await lightUp(null, { doc });
});
