import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, provide } from "vue";

const hoisted = vi.hoisted(() => ({ post: vi.fn(), forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
  const { makeStubForm } = await import("./oriel-form-stub");

  return {
    useForm: (method: string, url: string, data: Record<string, unknown>) => {
      const form = makeStubForm(method, url, data);
      hoisted.forms.push(form);

      return form;
    },
    usePage: () => ({ props: {} }),
    router: {
      post: hoisted.post,
      reload: vi.fn(),
      visit: vi.fn(),
      get: vi.fn(),
    },
  };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { REACTIVE_CALL, REACTIVE_KEY } from "@/protocol";
import { orielItemActionKey } from "@/composables/orielItemAction";

/**
 * Actions whose closure writes form state: the click is the form's reactive round trip naming the
 * action (and, for an item action, its field and item), never a post to a route.
 */

function input(name: string, value = ""): OrielNode {
  return { type: "text-input", props: { name, label: name, default: value } };
}

function item(
  index: string,
  product: string,
  itemActions?: Record<string, unknown>,
): OrielNode {
  return {
    type: "repeater-item",
    ...(itemActions === undefined ? {} : { props: { itemActions } }),
    children: [
      input(`items.${index}.product_id`, product),
      input(`items.${index}.unit_price`),
    ],
  };
}

const reset: OrielNode = {
  type: "action",
  key: "reset",
  props: {
    label: "Reset",
    color: "danger",
    writesState: "reset",
    confirm: true,
    modal: {
      heading: "Are you sure?",
      submitLabel: "Confirm",
      cancelLabel: "Cancel",
    },
  },
};

function form(): OrielNode {
  return {
    type: "form",
    props: { action: "/orders", reactive: "/orders/_oriel/reactive" },
    children: [
      {
        type: "section",
        props: { heading: "Order items" },
        slots: { "after-header": [reset] },
        children: [
          {
            type: "repeater",
            props: { name: "items", label: "Items", translations: {} },
            children: [
              item("0", "7", { "open-product": { url: "/products/7/edit" } }),
              item("1", "", { "open-product": { hidden: true } }),
            ],
            slots: {
              template: [item("*", "", { "open-product": { hidden: true } })],
              "item-actions": [
                {
                  type: "action",
                  key: "open-product",
                  props: { label: "Open product", urlInNewTab: true },
                },
                {
                  type: "action",
                  key: "clear-price",
                  props: { label: "Clear price", writesState: "clear-price" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

function lastBody(): Record<string, unknown> {
  return (
    hoisted.post.mock.calls.at(-1)![1] as Record<
      string,
      Record<string, unknown>
    >
  )[REACTIVE_KEY]!;
}

function buttons(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper
    .findAll("button")
    .filter((button) => button.text().trim() === label);
}

beforeEach(() => {
  hoisted.post.mockReset();
  hoisted.forms.length = 0;
  document.body.innerHTML = "";
});

describe("an action writing form state", () => {
  it("sends the form's round trip naming a section header action once it is confirmed", async () => {
    const wrapper = mount(OrielNodeRenderer, {
      props: { node: form() },
      attachTo: document.body,
    });
    await flushPromises();
    hoisted.post.mockClear();

    await buttons(wrapper, "Reset")[0]!.trigger("click");
    await flushPromises();

    // The confirmation holds the click: nothing has left yet.
    expect(hoisted.post).not.toHaveBeenCalled();

    [...document.body.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Confirm")!
      .click();
    await flushPromises();

    expect(hoisted.post).toHaveBeenCalledTimes(1);
    expect(hoisted.post.mock.calls[0]![0]).toBe("/orders/_oriel/reactive");
    expect(lastBody()).toMatchObject({
      updated: null,
      [REACTIVE_CALL]: { action: "reset" },
      state: { items: [{ product_id: "7" }, { product_id: "" }] },
    });
    wrapper.unmount();
  });

  it("names the field and the item an item action was clicked in", async () => {
    const wrapper = mount(OrielNodeRenderer, {
      props: { node: form() },
      attachTo: document.body,
    });
    await flushPromises();
    hoisted.post.mockClear();

    await buttons(wrapper, "Clear price")[1]!.trigger("click");
    await flushPromises();

    expect(lastBody()).toMatchObject({
      [REACTIVE_CALL]: { action: "clear-price", field: "items", item: 1 },
    });
    wrapper.unmount();
  });

  it("draws an item action where its item answers it visible, with the url that item answered", async () => {
    const wrapper = mount(OrielNodeRenderer, {
      props: { node: form() },
      attachTo: document.body,
    });
    await flushPromises();

    const actions = wrapper.findAll('[data-slot="oriel-item-actions"]');

    // Row 0 draws Open product; row 1, blank, does not. Clear price is in both.
    expect(actions[0]!.text()).toContain("Open product");
    expect(actions[1]!.text()).not.toContain("Open product");
    expect(actions[1]!.text()).toContain("Clear price");

    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    await buttons(wrapper, "Open product")[0]!.trigger("click");

    expect(open).toHaveBeenCalledWith("/products/7/edit", "_blank", "noopener");
    open.mockRestore();
    wrapper.unmount();
  });

  // ADR-0160 member 8: a group item writing state takes the same round trip as a button.
  it("sends the round trip from a state writing item in an action group, once confirmed", async () => {
    const grouped = form();
    grouped.children![0]!.slots = {
      "after-header": [
        {
          type: "action-group",
          props: { label: "More", translations: { openMenu: "Open menu" } },
          children: [
            { ...reset, props: { ...reset.props, label: "Reset items" } },
          ],
        },
      ],
    };
    const wrapper = mount(OrielNodeRenderer, {
      props: { node: grouped },
      attachTo: document.body,
    });
    await flushPromises();
    hoisted.post.mockClear();

    buttons(wrapper, "More")[0]!.element.click();
    await flushPromises();
    [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="dropdown-menu-item"]',
      ),
    ]
      .find((entry) => entry.textContent?.trim() === "Reset items")!
      .click();
    await flushPromises();

    expect(hoisted.post).not.toHaveBeenCalled();

    [...document.body.querySelectorAll("button")]
      .find((button) => button.textContent?.trim() === "Confirm")!
      .click();
    await flushPromises();

    expect(hoisted.post).toHaveBeenCalledTimes(1);
    expect(lastBody()).toMatchObject({ [REACTIVE_CALL]: { action: "reset" } });
    wrapper.unmount();
  });

  it("hands a state writing group item to the item context around it, as a button does", async () => {
    const fire = vi.fn();
    const Host = defineComponent({
      setup() {
        provide(orielItemActionKey, { fire });

        return () =>
          h(OrielNodeRenderer, {
            node: {
              type: "action-group",
              props: { label: "More", translations: { openMenu: "Open menu" } },
              children: [
                {
                  type: "action",
                  key: "clear-price",
                  props: { label: "Clear price", writesState: "clear-price" },
                },
              ],
            },
          });
      },
    });
    const wrapper = mount(Host, { attachTo: document.body });

    buttons(wrapper, "More")[0]!.element.click();
    await flushPromises();
    [
      ...document.body.querySelectorAll<HTMLElement>(
        '[data-slot="dropdown-menu-item"]',
      ),
    ]
      .find((entry) => entry.textContent?.trim() === "Clear price")!
      .click();
    await flushPromises();

    expect(fire).toHaveBeenCalledTimes(1);
    expect(fire.mock.calls[0]![0]).toMatchObject({
      writesState: "clear-price",
    });
    expect(hoisted.post).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

describe("an action group in a repeater item", () => {
  it("hands a posting group item to the item context around it, as a lone action does, and a GET one it leaves to the visit", async () => {
    const fire = vi.fn();
    const Host = defineComponent({
      setup() {
        provide(orielItemActionKey, { fire });

        return () =>
          h(OrielNodeRenderer, {
            node: {
              type: "action-group",
              props: { label: "More", translations: { openMenu: "Open menu" } },
              children: [
                { type: "action", key: "archive", props: { label: "Archive", action: "/rows/1/archive" } },
                { type: "action", key: "open", props: { label: "Open", action: "/rows/1", method: "get" } },
              ],
            },
          });
      },
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const choose = async (label: string) => {
      buttons(wrapper, "More")[0]!.element.click();
      await flushPromises();
      [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((entry) => entry.textContent?.trim() === label)!.click();
      await flushPromises();
    };

    await choose("Open");
    expect(fire).not.toHaveBeenCalled();

    await choose("Archive");
    expect(fire).toHaveBeenCalledTimes(1);
    expect(fire.mock.calls[0]![0]).toMatchObject({ action: "/rows/1/archive" });
    wrapper.unmount();
  });
});

describe("a field's own prefix, suffix and hint actions (core ADR-0060 and ADR-0081 amendments)", () => {
  const copy: OrielNode = { type: "action", key: "copy-cost", props: { label: "Copy to price", writesState: "copy-cost" } };
  const halve: OrielNode = { type: "action", key: "halve", props: { label: "Halve", writesState: "halve" } };
  const generate: OrielNode = { type: "action", key: "generate-sku", props: { label: "Generate", writesState: "generate-sku" } };
  const affixed: OrielNode = {
    type: "form",
    props: { action: "/products", reactive: "/products/_oriel/reactive" },
    children: [
      { type: "text-input", props: { name: "cost", label: "Cost", default: "12.50", prefix: "$" }, slots: { "prefix-actions": [halve], "suffix-actions": [copy] } },
      { type: "text-input", props: { name: "price", label: "Price", default: "" } },
      { type: "text-input", props: { name: "sku", label: "SKU", default: "" }, slots: { "after-label": [generate] } },
    ],
  };

  it("draws the affix actions on each side of the control and sends each click as the form's round trip", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: affixed }, attachTo: document.body });
    await flushPromises();
    hoisted.post.mockClear();

    const row = wrapper.get('[data-slot="affixes"]');
    const order = [...row.element.children].flatMap((child) =>
      child.matches('[data-slot$="-region"]') ? [...child.children].map((inner) => inner.getAttribute("data-slot")) : [child.getAttribute("data-slot") ?? child.tagName],
    );
    // v5's wrapper puts the actions outermost: prefix actions first, suffix actions last.
    expect(order).toEqual(["affix-prefix-actions", "affix-prefix", "DIV", "affix-suffix-actions"]);

    for (const [label, key] of [["Copy to price", "copy-cost"], ["Halve", "halve"], ["Generate", "generate-sku"]] as const) {
      await buttons(wrapper, label)[0]!.trigger("click");
      await flushPromises();
      expect(lastBody()).toMatchObject({ updated: null, [REACTIVE_CALL]: { action: key }, state: { cost: "12.50" } });
    }

    expect(hoisted.post).toHaveBeenCalledTimes(3);
    wrapper.unmount();
  });

  it("draws an untuned field's control bare, with no affix row", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: affixed }, attachTo: document.body });
    await flushPromises();

    expect(wrapper.findAll('[data-slot="affixes"]')).toHaveLength(1);
    wrapper.unmount();
  });
});

// v5 lets one action factory sit on many fields, so two fields can carry a state writing action of
// one key; the call names the field whose own action was clicked and core runs that one (core
// ADR-0159 amendment of 2026-12-02).
describe("a state writing action in a field's own slot", () => {
  const clear = (label: string): OrielNode => ({ type: "action", key: "clear", props: { label, writesState: "clear" } });

  function twins(slot: string): OrielNode {
    return {
      type: "form",
      key: "twins",
      props: { action: "/twins", reactive: "/twins/_oriel/reactive" },
      children: [
        { type: "text-input", props: { name: "first", label: "First", default: "a" }, slots: { [slot]: [clear("Clear first")] } },
        { type: "text-input", props: { name: "second", label: "Second", default: "b" }, slots: { [slot]: [clear("Clear second")] } },
        {
          type: "section",
          props: { heading: "More" },
          slots: { "after-header": [{ type: "action", key: "wipe", props: { label: "Wipe", writesState: "wipe" } }] },
          children: [],
        },
      ],
    };
  }

  async function click(slot: string, label: string): Promise<Record<string, unknown>> {
    const wrapper = mount(OrielNodeRenderer, { props: { node: twins(slot) }, attachTo: document.body });
    await flushPromises();
    hoisted.post.mockClear();

    await buttons(wrapper, label)[0]!.trigger("click");
    await flushPromises();
    wrapper.unmount();

    return lastBody()[REACTIVE_CALL] as Record<string, unknown>;
  }

  it("names the field whose suffix action was clicked", async () => {
    expect(await click("suffix-actions", "Clear second")).toEqual({ action: "clear", field: "second" });
  });

  it("names the field whose hint action was clicked", async () => {
    expect(await click("after-label", "Clear first")).toEqual({ action: "clear", field: "first" });
  });

  it("names no field for an action outside a field", async () => {
    expect(await click("suffix-actions", "Wipe")).toEqual({ action: "wipe" });
  });
});

// v5 hands a group's members the group's own owner (packages/schemas/src/Components/Concerns/
// HasActions.php:155), so a member at any group depth in a field's slot names that field (core
// ADR-0159 amendment of 2026-12-02, round 23).
describe("a state writing action in a group in a field's own slot", () => {
  const clear = (label: string): OrielNode => ({ type: "action", key: "clear", props: { label, writesState: "clear" } });

  function twins(group: (label: string) => OrielNode): OrielNode {
    return {
      type: "form",
      key: "twins",
      props: { action: "/twins", reactive: "/twins/_oriel/reactive" },
      children: [
        { type: "text-input", props: { name: "first", label: "First", default: "a" }, slots: { "suffix-actions": [group("Clear first")] } },
        { type: "text-input", props: { name: "second", label: "Second", default: "b" }, slots: { "suffix-actions": [group("Clear second")] } },
      ],
    };
  }

  async function click(group: (label: string) => OrielNode, label: string, open?: string): Promise<Record<string, unknown>> {
    const wrapper = mount(OrielNodeRenderer, { props: { node: twins(group) }, attachTo: document.body });
    await flushPromises();
    hoisted.post.mockClear();

    if (open !== undefined) {
      await wrapper.findAll("button").filter((button) => button.attributes("aria-label") === open || button.text().trim() === open).at(-1)!.trigger("click");
      await flushPromises();
    }

    const target = [...document.body.querySelectorAll<HTMLElement>("button, [data-slot=dropdown-menu-item]")].filter((element) => element.textContent?.trim() === label).at(-1)!;
    target.click();
    await flushPromises();
    wrapper.unmount();

    return lastBody()[REACTIVE_CALL] as Record<string, unknown>;
  }

  it("names the field for a member of a dropdown group", async () => {
    expect(await click((label) => ({ type: "action-group", props: { label: "More" }, children: [clear(label)] }), "Clear second", "More")).toEqual({ action: "clear", field: "second" });
  });

  it("names the field for a member of a button group", async () => {
    expect(await click((label) => ({ type: "action-group", props: { buttonGroup: true }, children: [clear(label)] }), "Clear first")).toEqual({ action: "clear", field: "first" });
  });

  it("names the field for a member of a dropdown group nested in a button group", async () => {
    expect(await click((label) => ({ type: "action-group", props: { buttonGroup: true }, children: [{ type: "action-group", props: { label: "More" }, children: [clear(label)] }] }), "Clear second", "More")).toEqual({ action: "clear", field: "second" });
  });
});
