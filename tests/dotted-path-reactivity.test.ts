import { describe, expect, it } from "vitest";
import { computed, reactive } from "vue";
import { getPath, setPath } from "@/lib/dottedPath";

/** A write into reactive state is seen by whatever read the path, whether the key was there or not. */
describe("a dotted path over reactive state", () => {
    it.each([
        ["a key already there", { data: { pick: "" } }],
        ["a key not there yet", { data: {} }],
    ])("re-runs a computed that read %s", (_name, initial) => {
        const row = reactive<Record<string, unknown>>(structuredClone(initial));
        const read = computed(() => getPath(row, ["data", "pick"]));

        void read.value;
        setPath(row, ["data", "pick"], "7");

        expect(read.value).toBe("7");
    });

    it("still writes a __proto__ segment as plain data", () => {
        const row: Record<string, unknown> = {};

        setPath(row, ["__proto__", "polluted"], true);

        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        expect(getPath(row, ["__proto__", "polluted"])).toBe(true);
    });
});
