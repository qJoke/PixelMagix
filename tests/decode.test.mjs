import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeWithin } from '../js/decode.js';

test('a decoded picture is ready', async () => {
    assert.equal(await decodeWithin({ decode: () => Promise.resolve() }, 1000), true);
});

test('a picture that cannot be decoded, or takes too long, is not', async () => {
    assert.equal(await decodeWithin({ decode: () => Promise.reject(new Error('broken')) }, 1000), false);
    assert.equal(await decodeWithin({ decode: () => new Promise(() => {}) }, 20), false);
});

test('without decode() the loaded state answers', async () => {
    assert.equal(await decodeWithin({ complete: true, naturalWidth: 1280 }, 1000), true);
    assert.equal(await decodeWithin({ complete: true, naturalWidth: 0 }, 1000), false);
    assert.equal(await decodeWithin({ complete: false, naturalWidth: 0 }, 1000), false);
});
