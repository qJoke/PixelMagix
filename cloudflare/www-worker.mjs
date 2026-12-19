// www.pixelmagix.shop has no pages of its own: every address moves, for good, to the same one on the main domain.
export default {
    async fetch(request) {
        const { pathname, search } = new URL(request.url);
        return new Response(null, { status: 301, headers: { location: `https://pixelmagix.shop${pathname}${search}` } });
    }
};
