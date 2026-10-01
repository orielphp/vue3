/**
 * The client side image work a field asks for before an upload, done with the browser's own
 * decoder and a canvas (ADR-0127 T6): no library of ours parses a file format. The server
 * validates whatever arrives, so this is an affordance that saves bytes and a round trip.
 */

export interface TransformOptions {
    /** Centre crop to this width over height ratio first. */
    cropRatio?: number;
    resizeMode?: "cover" | "contain" | "force";
    width?: number;
    height?: number;
    /** Whether a resize may enlarge. */
    upscale: boolean;
    /** Whether the EXIF orientation is applied while drawing. */
    orient: boolean;
}

/** Output types a canvas can write; anything else leaves as a PNG. */
const OUTPUT_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Types this never touches: an SVG is not raster, and a canvas would flatten a GIF's frames. */
function isTransformable(file: File): boolean {
    return file.type.startsWith("image/") && file.type !== "image/svg+xml" && file.type !== "image/gif";
}

function wantsTransform(options: TransformOptions): boolean {
    return options.cropRatio !== undefined || (options.resizeMode !== undefined && (options.width !== undefined || options.height !== undefined));
}

/** The crop rectangle of a source that fits the ratio, centred. */
export function cropRect(width: number, height: number, ratio: number): { x: number; y: number; width: number; height: number } {
    if (width / height > ratio) {
        const cropped = Math.round(height * ratio);

        return { x: Math.round((width - cropped) / 2), y: 0, width: cropped, height };
    }

    const cropped = Math.round(width / ratio);

    return { x: 0, y: Math.round((height - cropped) / 2), width, height: cropped };
}

/** The output canvas size and the scale the source is drawn at, for a resize of a width by height source. */
export function resizeSize(
    width: number,
    height: number,
    options: Pick<TransformOptions, "resizeMode" | "width" | "height" | "upscale">,
): { canvasWidth: number; canvasHeight: number; scale: number } {
    const targetWidth = options.width ?? Math.round((options.height! * width) / height);
    const targetHeight = options.height ?? Math.round((options.width! * height) / width);
    const mode = options.resizeMode ?? "contain";
    let scale = mode === "cover" ? Math.max(targetWidth / width, targetHeight / height) : Math.min(targetWidth / width, targetHeight / height);

    if (mode === "force") {
        return options.upscale || (targetWidth <= width && targetHeight <= height)
            ? { canvasWidth: targetWidth, canvasHeight: targetHeight, scale: Math.max(targetWidth / width, targetHeight / height) }
            : { canvasWidth: width, canvasHeight: height, scale: 1 };
    }

    if (!options.upscale && scale > 1) {
        scale = 1;
    }

    if (mode === "cover") {
        const canvasWidth = options.upscale ? targetWidth : Math.min(targetWidth, Math.round(width * scale));
        const canvasHeight = options.upscale ? targetHeight : Math.min(targetHeight, Math.round(height * scale));

        return { canvasWidth, canvasHeight, scale };
    }

    return { canvasWidth: Math.round(width * scale), canvasHeight: Math.round(height * scale), scale };
}

/**
 * The file as the field asked it to be sent: cropped to a ratio and resized, with the orientation
 * applied. The same file comes back when nothing was asked for or the type is not one a canvas
 * should redraw, and when the browser cannot decode it, so a failure here only costs the saving.
 */
export async function transformImage(file: File, options: TransformOptions): Promise<File> {
    if (!isTransformable(file) || !wantsTransform(options) || typeof createImageBitmap !== "function") {
        return file;
    }

    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: options.orient ? "from-image" : "none" });
        const crop = options.cropRatio === undefined ? { x: 0, y: 0, width: bitmap.width, height: bitmap.height } : cropRect(bitmap.width, bitmap.height, options.cropRatio);
        const hasResize = options.resizeMode !== undefined && (options.width !== undefined || options.height !== undefined);
        const size = hasResize
            ? resizeSize(crop.width, crop.height, options)
            : { canvasWidth: crop.width, canvasHeight: crop.height, scale: 1 };

        const canvas = document.createElement("canvas");
        canvas.width = size.canvasWidth;
        canvas.height = size.canvasHeight;

        const context = canvas.getContext("2d");

        if (context === null) {
            bitmap.close();

            return file;
        }

        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";

        const drawnWidth = crop.width * size.scale;
        const drawnHeight = crop.height * size.scale;

        context.drawImage(
            bitmap,
            crop.x,
            crop.y,
            crop.width,
            crop.height,
            (size.canvasWidth - drawnWidth) / 2,
            (size.canvasHeight - drawnHeight) / 2,
            drawnWidth,
            drawnHeight,
        );
        bitmap.close();

        const type = OUTPUT_TYPES.has(file.type) ? file.type : "image/png";
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));

        if (blob === null) {
            return file;
        }

        const name = type === file.type ? file.name : file.name.replace(/\.[^.]+$/, "") + ".png";

        return new File([blob], name, { type, lastModified: Date.now() });
    } catch {
        return file;
    }
}

/** The width over height of an image file, or undefined where the browser cannot read it. */
export async function imageRatio(file: Blob): Promise<number | undefined> {
    if (typeof createImageBitmap !== "function") {
        return undefined;
    }

    try {
        const bitmap = await createImageBitmap(file);
        const ratio = bitmap.width / bitmap.height;

        bitmap.close();

        return ratio;
    } catch {
        return undefined;
    }
}
