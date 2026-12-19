// A change of channel on the TV: the next picture fades in over the one on screen and settles into place. What was
// on screen stays whole underneath until then, so the screen never goes dark in between. The look and the timing
// are in style.css; only opacity and transform move.
import { animationsEnd, decodeWithin } from './decode.js';

export function createChannelFade({ ready = decodeWithin, timeout = 1500 } = {}) {
    let finish = null;

    // `from`: the layers on screen (the still and, when it plays, its clip). `to`: the next still.
    // Resolves when only the next still is left, or when another change takes over.
    return function change(from, to) {
        finish?.();
        return new Promise(resolve => {
            const end = () => {
                if (finish !== end) return;
                finish = null;
                to.classList.add('is-active');
                to.classList.remove('is-entering');
                from.forEach(layer => layer.classList.remove('is-leaving'));
                resolve();
            };
            finish = end;
            from.forEach(layer => {
                layer.classList.add('is-leaving');
                layer.classList.remove('is-active');
            });
            ready(to, timeout).then(ok => {
                if (finish !== end) return undefined;
                if (!ok) return end();
                to.classList.add('is-active', 'is-entering');
                return animationsEnd(to).then(end);
            });
        });
    };
}
