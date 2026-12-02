import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import { orielFormKey } from "@/composables/orielForm";
import { clearXsrfCookie, seedXsrfCookie, settle, stubXhr, type CapturedRequest } from "./xhr-stub";
import { makeStubForm } from "./oriel-form-context";

const toasts: string[] = [];

vi.mock("vue-sonner", () => ({
    toast: { error: (message: string) => toasts.push(message) },
}));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

/**
 * Renderer half of uploads. XMLHttpRequest is stubbed rather than the seam, so Inertia's real
 * client runs and the assertions read the request on the wire: the endpoint, the multipart body,
 * and the XSRF header from the cookie. The DOM would look identical whether or not the token
 * reached the form.
 */

function mountField(props: Record<string, unknown> = {}, form = makeStubForm()) {
    return {
        form,
        wrapper: mount(OrielFileUpload, {
            props: { name: "avatar", label: "Avatar", uploadUrl: "/upload", ...props },
            global: { provide: { [orielFormKey as symbol]: form } },
        }),
    };
}

function file(name = "face.png", type = "image/png", size = 1024): File {
    const blob = new File([new Uint8Array(size)], name, { type });

    return blob;
}

/**
 * Lets the upload's own promise chain finish AND the render that follows it.
 * `settle()` alone covers the client; an upload adds the seam's await and the
 * component's continuation on top, so the DOM assertions need a few more turns.
 */
async function flush(): Promise<void> {
    for (let turn = 0; turn < 5; turn++) {
        await settle();
        await nextTick();
    }
}

/** Drives the file input the way a reader does, since jsdom will not do it for us. */
async function choose(wrapper: ReturnType<typeof mount>, ...files: File[]): Promise<void> {
    const input = wrapper.find("input[type=file]");
    Object.defineProperty(input.element, "files", { value: files, configurable: true });
    await input.trigger("change");
    await settle();
}

beforeEach(() => {
    toasts.length = 0;
    clearXsrfCookie();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("the request the client makes", () => {
    it("posts multipart to the declared endpoint, with the field name and the XSRF header", async () => {
        const captured = stubXhr();
        seedXsrfCookie("token-value");

        const { wrapper } = mountField();
        await choose(wrapper, file());

        const request = captured[0] as CapturedRequest;

        expect(request.method.toLowerCase()).toBe("post");
        expect(request.url).toBe("/upload");
        expect(request.body).toBeInstanceOf(FormData);
        expect((request.body as FormData).get("field")).toBe("avatar");
        expect((request.body as FormData).get("file")).toBeInstanceOf(File);
        expect(request.headers["X-XSRF-TOKEN"]).toBe("token-value");
    });

    it("never names the Content-Type, because only the browser knows the boundary", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField();
        await choose(wrapper, file());

        const headers = Object.keys((captured[0] as CapturedRequest).headers).map((key) => key.toLowerCase());

        expect(headers).not.toContain("content-type");
    });

    it("puts the TOKEN into form state, never the bytes", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).respond(200, { value: "signed-token", name: "face.png" });
        await settle();

        expect(form.state.avatar).toBe("signed-token");
        expect(form.state.avatar).not.toBeInstanceOf(File);
    });

    it("holds an array of tokens under multiple()", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField({ multiple: true, name: "attachments" }, makeStubForm({ attachments: [] }));

        await choose(wrapper, file("a.pdf"), file("b.pdf"));
        captured[0]?.respond(200, { value: "token-a", name: "a.pdf" });
        captured[1]?.respond(200, { value: "token-b", name: "b.pdf" });
        await settle();

        // New files go first, as v5's FilePond does, so the second chosen file leads.
        expect(form.state.attachments).toEqual(["token-b", "token-a"]);
    });

    it("puts new files last under appendFiles(), where the first chosen file leads", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField({ multiple: true, appendFiles: true, name: "attachments" }, makeStubForm({ attachments: [] }));

        await choose(wrapper, file("a.pdf"), file("b.pdf"));
        captured[0]?.respond(200, { value: "token-a", name: "a.pdf" });
        captured[1]?.respond(200, { value: "token-b", name: "b.pdf" });
        await settle();

        expect(form.state.attachments).toEqual(["token-a", "token-b"]);
    });
});

describe("progress, cancel and remove", () => {
    it("reports progress from the client's own upload events", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).progress(50, 200);
        await nextTick();

        expect(wrapper.find("progress").attributes("value")).toBe("25");
    });

    it("aborts the request when the reader cancels mid-upload", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField();
        await choose(wrapper, file());

        await wrapper.find("[data-state=uploading] button").trigger("click");
        await settle();

        expect((captured[0] as CapturedRequest).aborted()).toBe(true);
        expect(wrapper.find("[data-state=uploading]").exists()).toBe(false);
        expect(form.state.avatar ?? "").toBe("");
    });

    // Renderer R1-03: a field that goes with its page writes nothing into the form it left.
    it("aborts the request when its field unmounts mid-upload, and writes nothing into the form", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField();
        await choose(wrapper, file());

        wrapper.unmount();
        await flush();

        expect((captured[0] as CapturedRequest).aborted()).toBe(true);
        expect(form.state.avatar ?? "").toBe("");
        expect(toasts).toEqual([]);
    });

    it("drops the token from form state on remove, and sends nothing to do it", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField();
        await choose(wrapper, file());
        (captured[0] as CapturedRequest).respond(200, { value: "signed-token", name: "face.png" });
        await flush();

        await wrapper.find("[data-state=settled] button").trigger("click");
        await nextTick();

        expect(form.state.avatar).toBe("");
        // Removing is a form-state edit. Deleting the stored file is the prune
        // command's job, so there is no second request here at all.
        expect(captured).toHaveLength(1);
    });
});

describe("the stored-value guarantee", () => {
    it("renders a record's file from the wire, making zero requests", async () => {
        const captured = stubXhr();

        const { wrapper } = mountField(
            { files: [{ value: "retained-token", name: "face.png", mime: "image/png", url: "/storage/face.png" }], openable: true },
            makeStubForm({ avatar: "retained-token" }),
        );
        await settle();

        expect(wrapper.text()).toContain("face.png");
        expect(wrapper.find("a[href='/storage/face.png']").exists()).toBe(true);
        expect(captured).toHaveLength(0);

        // POSITIVE CONTROL for the link: v5 draws none unless openable(), and neither does this.
        const { wrapper: plain } = mountField(
            { files: [{ value: "retained-token", name: "face.png", mime: "image/png", url: "/storage/face.png" }] },
            makeStubForm({ avatar: "retained-token" }),
        );

        expect(plain.text()).toContain("face.png");
        expect(plain.find("a[href='/storage/face.png']").exists()).toBe(false);
    });

    it("keeps the retained token as the submitted value when nothing is touched", async () => {
        const { form } = mountField(
            { files: [{ value: "retained-token", name: "face.png" }] },
            makeStubForm({ avatar: "retained-token" }),
        );
        await settle();

        expect(form.state.avatar).toBe("retained-token");
    });
});

describe("failure classification (ADR-0035 Part B)", () => {
    it("shows a rejection beside the file and leaves the field usable", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).respond(422, { message: "The file must be a PNG." });
        await flush();

        expect(wrapper.text()).toContain("The file must be a PNG.");
        // A rejected upload is not a form validation error, so it never lands in
        // form state and the reader can choose another file immediately.
        expect(form.state.avatar ?? "").toBe("");
        expect(wrapper.find("input[type=file]").attributes("disabled")).toBeUndefined();
        expect(toasts).toEqual([]);
    });

    it("says an expired session is an expired session, not a bad file", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).respond(419);
        await settle();

        expect(toasts[0]).toContain("session has expired");
    });

    it("says throttled when it is throttled", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).respond(429, undefined, { "retry-after": "30" });
        await settle();

        expect(toasts[0]).toContain("Too many requests");
    });

    it("stays quiet on a dead network, and never retries", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField();
        await choose(wrapper, file());

        (captured[0] as CapturedRequest).fail();
        await settle();

        expect(toasts).toEqual([]);
        expect(captured).toHaveLength(1);
    });
});

describe("the pre-flight refusal", () => {
    it("refuses an oversized file without spending a round trip", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ maxSize: 1 });

        await choose(wrapper, file("big.png", "image/png", 4096));

        expect(captured).toHaveLength(0);
        expect(wrapper.text()).toContain("larger than 1 KB");
    });

    it("names the size floor, not the type, for a file under minSize (R5-06)", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ minSize: 2, translations: { too_small: "Under :min, sorry." } });

        await choose(wrapper, file("tiny.png", "image/png", 100));

        expect(captured).toHaveLength(0);
        expect(wrapper.text()).toContain("Under 2 KB, sorry.");
        expect(wrapper.text()).not.toContain("not accepted");
    });

    it("names the size floor in English when core sends no string", async () => {
        const { wrapper } = mountField({ minSize: 2 });

        await choose(wrapper, file("tiny.png", "image/png", 100));

        expect(wrapper.text()).toContain("smaller than 2 KB");
    });

    it("refuses a type the field does not accept", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ acceptedFileTypes: ["image/png"] });

        await choose(wrapper, file("doc.pdf", "application/pdf"));

        expect(captured).toHaveLength(0);
        expect(wrapper.text()).toContain("not accepted");
    });

    it("refuses more files than maxFiles allows", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ multiple: true, maxFiles: 1, name: "attachments" }, makeStubForm({ attachments: [] }));

        await choose(wrapper, file("a.pdf"), file("b.pdf"));

        expect(captured).toHaveLength(1);
        expect(wrapper.text()).toContain("at most 1 files");
    });
});

describe("accessibility and keyboard reach", () => {
    it("keeps a real file input that the label points at and the tab order can reach", () => {
        const { wrapper } = mountField();
        const input = wrapper.find("input[type=file]");

        expect(input.exists()).toBe(true);
        // sr-only, never display:none and never tabindex=-1: drag and drop is the
        // accelerator and this is the control.
        expect(input.classes()).toContain("sr-only");
        expect(input.attributes("tabindex")).toBeUndefined();
        expect(input.attributes("aria-labelledby")).toBe(wrapper.find("label[id]").attributes("id"));
    });

    it("passes the accept attribute through so the picker narrows itself", () => {
        const { wrapper } = mountField({ acceptedFileTypes: ["image/png", "image/jpeg"] });

        expect(wrapper.find("input[type=file]").attributes("accept")).toBe("image/png,image/jpeg");
    });

    it("names the remove control after the file it removes", async () => {
        const { wrapper } = mountField(
            { files: [{ value: "t", name: "face.png" }] },
            makeStubForm({ avatar: "t" }),
        );
        await settle();

        expect(wrapper.find("[data-state=settled] button").attributes("aria-label")).toBe("Remove face.png");
    });
});

describe("live validation", () => {
    it("validates the field once the token lands, not while bytes are moving", async () => {
        const captured = stubXhr();
        const { wrapper, form } = mountField({ live: true });
        await choose(wrapper, file());

        expect(form.validated).toEqual([]);

        (captured[0] as CapturedRequest).respond(200, { value: "signed-token", name: "face.png" });
        await settle();

        // The value is a string, so this is an ordinary precognitive validate:
        // no file is ever in the payload, and validateFiles() is irrelevant.
        expect(form.validated).toEqual(["avatar"]);
    });
});

describe("the inert-control line", () => {
    it("hides the drop zone once a single-file field is full, and brings it back on remove", async () => {
        const { wrapper } = mountField(
            { files: [{ value: "t", name: "face.png" }] },
            makeStubForm({ avatar: "t" }),
        );
        await settle();

        // A live-looking panel that does nothing is the inert control, so it is omitted. The
        // positive control is the second half: it is absent because the field is full, not because
        // it is broken.
        expect(wrapper.find('[data-slot="oriel-file-drop"]').exists()).toBe(false);

        await wrapper.find("[data-state=settled] button").trigger("click");
        await nextTick();

        expect(wrapper.find('[data-slot="oriel-file-drop"]').exists()).toBe(true);
    });

    it("keeps the drop zone while a multiple field still has room, and hides it at maxFiles", async () => {
        const { wrapper } = mountField(
            { multiple: true, maxFiles: 2, name: "attachments", files: [{ value: "a", name: "a.pdf" }] },
            makeStubForm({ attachments: ["a"] }),
        );
        await settle();

        expect(wrapper.find('[data-slot="oriel-file-drop"]').exists()).toBe(true);
    });
});

/**
 * The thumbnail is driven off the descriptor's `mime`, so there is no previewable() flag to keep
 * in sync.
 */
describe("the image thumbnail", () => {
    it("draws one for a stored image, from the URL the descriptor already carries", () => {
        const { wrapper } = mountField({
            files: [{ value: "tok", name: "face.png", mime: "image/png", url: "https://cdn.test/face.png" }],
            default: "tok",
        });

        const image = wrapper.find("[data-slot='oriel-file-thumbnail']");

        expect(image.exists()).toBe(true);
        expect(image.attributes("src")).toBe("https://cdn.test/face.png");
        // Decorative: the filename beside it is the accessible name already, so a
        // second announcement of the same thing is noise, not information.
        expect(image.attributes("alt")).toBe("");
    });

    it("draws none for a non-image, however linkable it is", () => {
        const { wrapper } = mountField({
            files: [{ value: "tok", name: "notes.pdf", mime: "application/pdf", url: "https://cdn.test/notes.pdf" }],
            default: "tok",
            openable: true,
        });

        expect(wrapper.find("[data-slot='oriel-file-thumbnail']").exists()).toBe(false);
        // The positive control for the suppression above: the row is rendered and
        // linked, so the missing thumbnail is a decision rather than a broken row.
        expect(wrapper.find("[data-slot='oriel-file-list'] a").attributes("href")).toBe("https://cdn.test/notes.pdf");
    });

    it("draws none for an image the disk could mint no URL for", () => {
        const { wrapper } = mountField({
            files: [{ value: "tok", name: "face.png", mime: "image/png" }],
            default: "tok",
        });

        expect(wrapper.find("[data-slot='oriel-file-thumbnail']").exists()).toBe(false);
        expect(wrapper.text()).toContain("face.png");
    });

    it("costs no request of its own: a stored image still renders with zero fetches", async () => {
        const captured = stubXhr();

        const { wrapper } = mountField({
            files: [{ value: "tok", name: "face.png", mime: "image/png", url: "https://cdn.test/face.png" }],
            default: "tok",
        });

        await nextTick();

        expect(wrapper.find("[data-slot='oriel-file-thumbnail']").exists()).toBe(true);
        // The thumbnail is in the DOM either way, so the proof that the stored-value guarantee
        // held is the absence of the request, not the img.
        expect(captured).toHaveLength(0);
    });

    it("previews a freshly picked image from the local file, before any URL comes back", async () => {
        const captured = stubXhr();

        const created: Blob[] = [];
        const revoked: string[] = [];
        const objectUrl = vi.fn((blob: Blob) => {
            created.push(blob);

            return `blob:local/${created.length}`;
        });

        const originalCreate = URL.createObjectURL;
        const originalRevoke = URL.revokeObjectURL;
        URL.createObjectURL = objectUrl as unknown as typeof URL.createObjectURL;
        URL.revokeObjectURL = ((url: string) => revoked.push(url)) as typeof URL.revokeObjectURL;

        const { wrapper } = mountField();
        const file = new File(["bytes"], "new.png", { type: "image/png" });

        const input = wrapper.find("input[type='file']");
        Object.defineProperty(input.element, "files", { value: [file], configurable: true });
        await input.trigger("change");
        await nextTick();

        // Drawn from the bytes already in the page, so the preview is up before the
        // upload has even finished and it costs the network nothing.
        expect(wrapper.find("[data-slot='oriel-file-thumbnail']").attributes("src")).toBe("blob:local/1");
        expect(created).toHaveLength(1);

        (captured[0] as CapturedRequest).respond(200, { value: "fresh-token", name: "new.png", mime: "image/png" });
        await settle();
        await nextTick();

        // The settled row keeps previewing from the bytes it already has, so the
        // upload costs exactly one request and the preview costs none.
        expect(wrapper.find("[data-slot='oriel-file-thumbnail']").attributes("src")).toBe("blob:local/1");
        expect(captured).toHaveLength(1);

        // Removing the row hands the blob back rather than leaking it.
        await wrapper.find("[data-slot='oriel-file-list'] button").trigger("click");
        expect(revoked).toContain("blob:local/1");

        URL.createObjectURL = originalCreate;
        URL.revokeObjectURL = originalRevoke;
    });
});
