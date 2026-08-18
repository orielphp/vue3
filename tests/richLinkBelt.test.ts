import { describe, expect, it } from "vitest";
import { DISPLAY_BELT_LINK_SCHEMES, isDisplayBeltUri } from "@/lib/richLinkBelt";

/**
 * The L1 belt (2026-08-17 security audit): the rich editor's Link schemes,
 * narrowed to the ones the DISPLAY belt renders, so one stored value reads the
 * same way through both parsers.
 *
 * The belt is an INTERSECTION, and the two halves are asserted separately.
 * Tiptap's own validator is not importable, so what is tested here is the half
 * this module owns — the narrowing, and the fact that it can only ever narrow.
 * The integrated behaviour (a stored `tel:` link no longer surviving an edit
 * round trip, an `https:` one still surviving) is asserted at the browser layer
 * in the playground, where the real Tiptap schema runs.
 */
const allow = () => true;
const refuse = () => false;

describe("the rich editor's link belt", () => {
    it("names exactly the display belt's three schemes", () => {
        expect(DISPLAY_BELT_LINK_SCHEMES).toEqual(["http", "https", "mailto"]);
    });

    it.each(["https://example.test/page", "http://example.test", "mailto:someone@example.test"])(
        "allows %s, which the display belt renders",
        (url) => {
            expect(isDisplayBeltUri(url, allow)).toBe(true);
        },
    );

    it.each(["tel:+15551234567", "ftp://example.test/file.txt", "ftps://example.test", "sms:+15551234567", "callto:someone", "cid:part1", "xmpp:someone@example.test"])(
        "refuses %s, which the display belt would strip",
        (url) => {
            expect(isDisplayBeltUri(url, allow)).toBe(false);
        },
    );

    it.each(["/internal/page", "./sibling", "../parent", "#fragment", "page.html", "?query=1"])(
        "allows the relative URL %s, matching allowRelativeLinks() on the display side",
        (url) => {
            expect(isDisplayBeltUri(url, allow)).toBe(true);
        },
    );

    it("reads the scheme case-insensitively, as a URL scheme is", () => {
        expect(isDisplayBeltUri("HTTPS://example.test", allow)).toBe(true);
        expect(isDisplayBeltUri("TEL:+15551234567", allow)).toBe(false);
    });

    it("reads the scheme through unicode whitespace, as Tiptap's own matcher does", () => {
        // `t\tel:` normalises to `tel:`, so a padded scheme cannot smuggle
        // itself past the narrowing by looking relative.
        expect(isDisplayBeltUri("t\tel:+15551234567", allow)).toBe(false);
        expect(isDisplayBeltUri(" tel:+15551234567", allow)).toBe(false);
    });

    it("can only ever NARROW: whatever Tiptap refuses stays refused", () => {
        // The positive control for the intersection. Without the defaultValidate
        // call these would pass on the scheme check alone.
        expect(isDisplayBeltUri("https://example.test", refuse)).toBe(false);
        expect(isDisplayBeltUri("/internal/page", refuse)).toBe(false);
        expect(isDisplayBeltUri("javascript:window.__xss = true", refuse)).toBe(false);
    });

    it("refuses javascript: on its own scheme check too, not only through Tiptap", () => {
        // Belt and braces: the audit's inert-payload proof rests on Tiptap's
        // validator, and this asserts the narrowing would refuse it unaided.
        expect(isDisplayBeltUri("javascript:window.__xss = true", allow)).toBe(false);
        expect(isDisplayBeltUri("java\tscript:window.__xss = true", allow)).toBe(false);
    });
});
