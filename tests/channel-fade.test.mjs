import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChannelFade } from '../js/channel-fade.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

function layer(...initial) {
    const names = new Set(initial);
    const animation = {};
    animation.finished = new Promise((resolve, reject) => Object.assign(animation, { finish: resolve, cancel: reject }));
    return {
        names,
        animation,
        classList: { add: (...added) => added.forEach(name => names.add(name)), remove: (...gone) => gone.forEach(name => names.delete(name)) },
        getAnimations: () => [animation]
    };
}
const classes = element => [...element.names].sort().join(' ');

// `ready` answers only when the test says so.
function setup() {
    const waiting = [];
    const ready = image => new Promise(resolve => waiting.push({ image, resolve }));
    return { waiting, change: createChannelFade({ ready }) };
}

test('what was on screen stays there, underneath, until the next picture is decoded', async () => {
    const { change, waiting } = setup();
    const [still, clip, next] = [layer('is-active'), layer('is-shown'), layer()];
    change([still, clip], next);
    assert.equal(classes(still), 'is-leaving');
    assert.equal(classes(clip), 'is-leaving is-shown');
    assert.equal(classes(next), '', 'nothing arrives before it can be painted');
    waiting[0].resolve(true);
    await settle();
    assert.equal(classes(next), 'is-active is-entering');
    assert.equal(classes(still), 'is-leaving', 'still under the picture that fades in, so the screen never goes dark');
});

test('when the fade ends only the new picture is left', async () => {
    const { change, waiting } = setup();
    const [still, clip, next] = [layer('is-active'), layer('is-shown'), layer()];
    let ended = false;
    const done = change([still, clip], next).then(() => { ended = true; });
    waiting[0].resolve(true);
    await settle();
    assert.equal(ended, false);
    next.animation.finish();
    await done;
    assert.equal(classes(next), 'is-active');
    assert.equal(classes(still), '');
    assert.equal(classes(clip), 'is-shown', 'the clip is the caller\'s to hide');
});

test('a picture that is not decoded in time is shown without a fade', async () => {
    const { change, waiting } = setup();
    const [still, next] = [layer('is-active'), layer()];
    const done = change([still], next);
    waiting[0].resolve(false);
    await done;
    assert.equal(classes(next), 'is-active');
    assert.equal(classes(still), '');
});

test('a new change ends the one in progress first, and its late answers change nothing', async () => {
    const { change, waiting } = setup();
    const [a, b, c] = [layer('is-active'), layer(), layer()];
    const first = change([a], b);
    waiting[0].resolve(true);
    await settle();
    const second = change([b], c);
    await first;
    assert.equal(classes(a), '');
    assert.equal(classes(b), 'is-leaving');
    b.animation.cancel(new Error('cancelled'));
    await settle();
    assert.equal(classes(b), 'is-leaving', 'still under the picture to come');
    waiting[1].resolve(true);
    await settle();
    c.animation.finish();
    await second;
    assert.deepEqual([a, b, c].map(classes), ['', '', 'is-active']);
});

test('a change begun before the first picture was ready never shows that picture late', async () => {
    const { change, waiting } = setup();
    const [a, b] = [layer('is-active'), layer()];
    change([a], b);
    const back = change([b], a);
    waiting[0].resolve(true);
    await settle();
    assert.equal(classes(b), 'is-leaving', 'b was never faded in');
    waiting[1].resolve(true);
    await settle();
    a.animation.finish();
    await back;
    assert.deepEqual([a, b].map(classes), ['is-active', '']);
});

test('a browser without getAnimations gets the new picture at once', async () => {
    const { change, waiting } = setup();
    const [still, next] = [layer('is-active'), layer()];
    delete next.getAnimations;
    const done = change([still], next);
    waiting[0].resolve(true);
    await done;
    assert.equal(classes(next), 'is-active');
});
