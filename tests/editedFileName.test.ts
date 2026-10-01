import { describe, expect, it } from "vitest";
import { editedFileName, safeDownloadName } from "@/lib/editedFileName";

describe("editedFileName", () => {
    it("appends -v1 to an ordinary name and takes the extension from the output type", () => {
        expect(editedFileName("photo.png", "image/png")).toBe("photo-v1.png");
        expect(editedFileName("photo.jpeg", "image/jpeg")).toBe("photo-v1.jpg");
        expect(editedFileName("photo.png", "image/webp")).toBe("photo-v1.webp");
        expect(editedFileName("anim.gif", "image/gif")).toBe("anim-v1.gif");
        expect(editedFileName("x.bmp", "image/bmp")).toBe("x-v1.png");
    });

    it("bumps an existing version", () => {
        expect(editedFileName("photo-v2.jpg", "image/jpeg")).toBe("photo-v3.jpg");
    });

    it("turns an svg into a png", () => {
        expect(editedFileName("logo.svg", "image/png")).toBe("logo-v1.png");
    });

    it("strips path separators", () => {
        const name = editedFileName("../../x.png", "image/png");

        expect(name).toBe("x-v1.png");
        expect(name).not.toMatch(/[/\\]/);
        expect(editedFileName("a\\b/c.png", "image/png")).toBe("abc-v1.png");
    });

    it("strips control characters and collapses whitespace", () => {
        expect(editedFileName("a\nb.png", "image/png")).toBe("ab-v1.png");
        expect(editedFileName("a\0b.png", "image/png")).toBe("ab-v1.png");
        expect(editedFileName("a   b\t c.png", "image/png")).toBe("a b c-v1.png");
    });

    it("caps a long stem", () => {
        const name = editedFileName(`${"a".repeat(300)}.png`, "image/png");

        expect(name).toBe(`${"a".repeat(100)}-v1.png`);
    });

    it("never returns an empty or dot leading stem", () => {
        expect(editedFileName(".hidden", "image/png")).toBe("hidden-v1.png");
        expect(editedFileName("", "image/png")).toBe("image-v1.png");
        expect(editedFileName("...", "image/png")).toBe("image-v1.png");
    });
});

describe("safeDownloadName", () => {
    it("keeps an ordinary name as it is", () => {
        expect(safeDownloadName("report final.pdf")).toBe("report final.pdf");
    });

    it("strips separators, control characters and leading dots", () => {
        expect(safeDownloadName("../../x.png")).toBe("x.png");
        expect(safeDownloadName("a\nb.png")).toBe("ab.png");
        expect(safeDownloadName("")).toBe("file");
        expect(safeDownloadName(".htaccess")).toBe("htaccess");
    });

    it("caps the whole name and keeps the extension", () => {
        const name = safeDownloadName(`${"a".repeat(300)}.png`);

        expect(name).toHaveLength(120);
        expect(name.endsWith(".png")).toBe(true);
    });
});
