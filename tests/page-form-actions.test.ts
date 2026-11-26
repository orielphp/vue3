import { mount } from "@vue/test-utils";
import { router } from "@inertiajs/vue3";
import { describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
  const { makeStubForm } = await import("./oriel-form-stub");

  return {
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
    useForm: (method: string, url: string, data: Record<string, unknown>) => {
      const form = makeStubForm(method, url, data);
      hoisted.forms.push(form);

      return form;
    },
  };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

// A resource page form's v5 form actions (ADR-0160): "Create & create another" names itself in the
// body so the page returns to an empty create form, and Cancel is a link to the list.
const createForm: OrielNode = {
  type: "form",
  props: {
    action: "/projects",
    createAnotherLabel: "Create & create another",
    cancelUrl: "/projects",
    cancelLabel: "Cancel",
  },
  children: [{ type: "text-input", props: { name: "name" } }],
};

const lastForm = () =>
  hoisted.forms.at(-1) as StubForm & {
    transformer?: (data: Record<string, unknown>) => Record<string, unknown>;
  };

describe("page form actions", () => {
  it("sends _oriel_another with the create-another submit, and not with the ordinary one", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: createForm } });
    const form = lastForm();

    expect(form.transformer?.({ name: "Ada" })).not.toHaveProperty(
      "_oriel_another",
    );

    await wrapper.find('[data-slot="create-another"]').trigger("click");

    expect(form.transformer?.({ name: "Ada" })).toMatchObject({
      name: "Ada",
      _oriel_another: true,
    });
  });

  it("draws Cancel as a link to the list after the submits, and nothing without a url", () => {
    const cancel = mount(OrielNodeRenderer, {
      props: { node: createForm },
    }).find('[data-slot="form-cancel"]');

    expect(cancel.element.tagName).toBe("A");
    expect(cancel.attributes("href")).toBe("/projects");
    expect(cancel.text()).toBe("Cancel");
    expect(
      mount(OrielNodeRenderer, {
        props: { node: { ...createForm, props: { action: "/projects" } } },
      })
        .find('[data-slot="form-cancel"]')
        .exists(),
    ).toBe(false);
  });

  it("visits the list through Inertia on a plain Cancel click, leaving a modified click to the browser", async () => {
    const visit = vi.spyOn(router, "visit").mockImplementation(() => undefined);
    const cancel = mount(OrielNodeRenderer, {
      props: { node: createForm },
    }).find('[data-slot="form-cancel"]');

    await cancel.trigger("click", { metaKey: true });

    expect(visit).not.toHaveBeenCalled();

    await cancel.trigger("click");

    expect(visit).toHaveBeenCalledWith("/projects");
    visit.mockRestore();
  });
});
