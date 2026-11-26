import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import { toast } from "vue-sonner";
import OrielTableCell from "@/components/table/OrielTableCell.vue";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

function cell(column: Record<string, unknown>, value: unknown) {
    return mount(OrielTableCell, {
        props: {
            column: column as never,
            value,
            copyLabel: "Copy :label",
            copyFailedLabel: "Could not copy to the clipboard.",
        },
        attachTo: document.body,
    });
}

it("reports a clipboard that refuses the write, beside a granted write that says nothing of failure", async () => {
    const error = vi.spyOn(toast, "error").mockImplementation(() => "");
    vi.spyOn(toast, "success").mockImplementation(() => "");

    vi.stubGlobal("navigator", {
        clipboard: { writeText: () => Promise.resolve() },
    });
    await cell({ key: "email", label: "Email address", copyable: true }, "ada@example.com").get("button").trigger("click");
    await flushPromises();
    expect(error).not.toHaveBeenCalled();

    vi.stubGlobal("navigator", {
        clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    });
    await cell({ key: "email", label: "Email address", copyable: true }, "ada@example.com").get("button").trigger("click");
    await flushPromises();
    expect(error).toHaveBeenCalledWith("Could not copy to the clipboard.");
});

it("names the tooltip through aria-describedby rather than a title attribute", async () => {
    const wrapper = cell(
        {
            key: "created_at",
            label: "Registered",
            tooltip: "Registered on 1 March",
        },
        "yesterday",
    );
    const trigger = wrapper.get('[data-slot="table-cell-tooltip"]');

    await trigger.trigger("focus");
    await flushPromises();

    const id = trigger.attributes("aria-describedby");
    expect(id).toBeTruthy();
    expect(document.getElementById(id!)?.textContent).toContain("Registered on 1 March");
    expect(trigger.attributes("title")).toBeUndefined();
});
