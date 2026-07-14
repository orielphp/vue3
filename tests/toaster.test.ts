import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Drive the toaster off a controllable page-props stub. immediate:true means
// the watch fires on mount for whatever notifications are present, so each
// test sets them before mounting.
const state = vi.hoisted(() => ({ notifications: [] as Array<Record<string, unknown>> }));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel: { notifications: state.notifications } } }),
}));

vi.mock("@/components/ui/sonner", () => ({
    Toaster: { name: "ToasterStub", inheritAttrs: false, render: () => null },
}));

vi.mock("vue-sonner", () => {
    const toast = Object.assign(vi.fn(), {
        success: vi.fn(),
        warning: vi.fn(),
        error: vi.fn(),
        info: vi.fn(),
    });

    return { toast };
});

import { toast } from "vue-sonner";
import OrielToaster from "../src/components/OrielToaster.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

beforeEach(() => {
    state.notifications = [];
    vi.clearAllMocks();
});

describe("OrielToaster", () => {
    it("maps the Filament status vocabulary onto vue-sonner, danger to error", () => {
        state.notifications = [
            { id: "1", title: "Saved", status: "success" },
            { id: "2", title: "Careful", status: "warning" },
            { id: "3", title: "Failed", status: "danger" },
            { id: "4", title: "Heads up", status: "info" },
            { id: "5", title: "Plain" },
        ];

        mount(OrielToaster);

        expect(toast.success).toHaveBeenCalledWith("Saved", expect.objectContaining({ id: "1" }));
        expect(toast.warning).toHaveBeenCalledWith("Careful", expect.objectContaining({ id: "2" }));
        expect(toast.error).toHaveBeenCalledWith("Failed", expect.objectContaining({ id: "3" }));
        expect(toast.info).toHaveBeenCalledWith("Heads up", expect.objectContaining({ id: "4" }));
        expect(toast).toHaveBeenCalledWith("Plain", expect.objectContaining({ id: "5" }));
    });

    it("forwards the body as description and the duration", () => {
        state.notifications = [
            { id: "1", title: "Saved", body: "All good", status: "success", duration: 8000 },
        ];

        mount(OrielToaster);

        expect(toast.success).toHaveBeenCalledWith("Saved", {
            id: "1",
            description: "All good",
            duration: 8000,
        });
    });

    it("shows each notification once, guarding a repeated id", () => {
        state.notifications = [
            { id: "dup", title: "First" },
            { id: "dup", title: "Second" },
        ];

        mount(OrielToaster);

        expect(toast).toHaveBeenCalledTimes(1);
        expect(toast).toHaveBeenCalledWith("First", expect.objectContaining({ id: "dup" }));
    });
});
