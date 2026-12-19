// Photos light up the first time they appear: a veil in the card's own colour covers the photo, then glides off
// with a soft edge of light while the photo settles into place (the look and the timing are in style.css). Only
// transforms move, so the compositor does the work. Called when the card is revealed, so the veil is in place
// before the card's first visible frame. Without JavaScript, with reduced motion or on any problem, the photo is
// simply shown.
import { animationsEnd, decodeWithin } from './decode.js';

export async function lightUp(img, { doc = document, ready = decodeWithin, timeout = 4000 } = {}) {
    const parent = img?.parentNode;
    if (!parent) return;
    const veil = doc.createElement('span');
    veil.className = 'photo-veil';
    veil.setAttribute('aria-hidden', 'true');
    parent.insertBefore(veil, img.nextSibling);
    img.classList.add('is-veiled');
    try {
        if (!await ready(img, timeout)) return;
        veil.classList.add('is-lifting');
        img.classList.remove('is-veiled');
        img.classList.add('is-settling');
        await animationsEnd(veil, img);
    } catch {
        // Decoration only: the photo below is what matters.
    } finally {
        img.classList.remove('is-veiled', 'is-settling');
        veil.remove();
    }
}
