const MAX_STEM = 100;
const MAX_DOWNLOAD_NAME = 120;
const VERSION = /-v(\d+)/;

const EXTENSIONS: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/gif": "gif",
};

function clean(name: string): string {
    return [...name]
        .filter((char) => !"/\\".includes(char) && char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127 && !/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(char))
        .join("")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "")
        .trim();
}

function split(name: string): { stem: string; extension: string } {
    const dot = name.lastIndexOf(".");

    return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" };
}

/** `{stem}-v{n}.{ext}`, the extension from the output type, never from the reader's name. */
export function editedFileName(original: string, type: string): string {
    const stem = split(clean(original)).stem.trim().slice(0, MAX_STEM) || "image";
    const versioned = VERSION.test(stem) ? stem.replace(VERSION, (_match, n: string) => `-v${Number(n) + 1}`) : `${stem}-v1`;

    return `${versioned}.${EXTENSIONS[type] ?? "png"}`;
}

/** A name safe to hand an `<a download>`: no separators or control characters, extension kept. */
export function safeDownloadName(name: string): string {
    const { stem, extension } = split(clean(name));
    const ext = extension.slice(0, 16);
    const base = stem.slice(0, MAX_DOWNLOAD_NAME - ext.length).trim();

    return base === "" ? `file${ext}` : `${base}${ext}`;
}
