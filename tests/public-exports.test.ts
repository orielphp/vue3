import { describe, expect, it } from "vitest";
import * as barrel from "@/index";
import { createDefaultRegistry } from "@/index";

// ADR-0052 D2: only a host-mounted surface is exported; a registered component is reached through
// the registry, so its props never become public contract.
const HOST_MOUNTED = ["OrielGlobalSearch", "OrielHookSlot", "OrielModalHost", "OrielNodeRenderer", "OrielPage", "OrielRenderer", "OrielShell", "OrielSimplePage", "OrielToaster"];

describe("the package's exported components", () => {
    it("are the host-mounted surfaces only", () => {
        const components = Object.keys(barrel).filter((name) => /^Oriel[A-Z]/.test(name));

        expect(components.sort()).toEqual(HOST_MOUNTED);
    });

    it("include no component the default registry resolves", () => {
        const registry = createDefaultRegistry();
        const exported = new Set<unknown>(Object.values(barrel));

        for (const type of ["text-entry", "text-input", "action", "action-group", "table", "region", "rich-editor", "stack"]) {
            const component = registry.resolve(type);

            expect(component, type).toBeDefined();
            expect(exported.has(component), type).toBe(false);
        }
    });
});
