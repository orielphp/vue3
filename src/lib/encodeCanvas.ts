/**
 * A canvas as a Blob, without `canvas.toBlob`. Chromium encodes a PNG or JPEG `toBlob` in idle tasks
 * on the main thread; on a busy page it waits up to 1 s for the first idle slice and, once one has
 * run, up to 5.7 s more for the rest, with nothing on screen. `toDataURL` encodes at once, for about
 * what the idle slices add up to (0.2 s for a 12 megapixel PNG). A canvas that encodes nothing
 * yields null, as `toBlob` does, and a tainted one throws.
 */
export function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality?: number): Blob | null {
    const url = canvas.toDataURL(type, quality);
    const comma = url.indexOf(",");
    const mime = /^data:([^;,]+)/.exec(url)?.[1];

    if (mime === undefined || comma < 0 || comma === url.length - 1) {
        return null;
    }

    const binary = atob(url.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index++) {
        bytes[index] = binary.charCodeAt(index);
    }

    return new Blob([bytes], { type: mime });
}
