// Waits until a picture can be painted: true once it is decoded, false if it fails or takes longer than `ms`.
export function decodeWithin(image, ms) {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), ms);
        const finish = ok => {
            clearTimeout(timer);
            resolve(ok);
        };
        if (typeof image.decode === 'function') {
            image.decode().then(() => finish(true), () => finish(false));
        } else {
            finish(Boolean(image.complete && image.naturalWidth));
        }
    });
}

// Resolves when every CSS animation now running on these elements has ended or was cancelled; at once where the
// browser cannot say (no getAnimations).
export function animationsEnd(...elements) {
    const running = elements.flatMap(element => element.getAnimations?.() ?? []);
    return Promise.allSettled(running.map(animation => animation.finished));
}
