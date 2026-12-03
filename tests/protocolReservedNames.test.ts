import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as protocol from "@/protocol";
import { fixturesDir } from "./fixtures";

/**
 * The wire names protocol.ts spells out, tied to core. Core guards its own side against the
 * reserved-name table in docs/advanced/wire-protocol.mdx (tests/ProtocolReservedNamesTest.php);
 * this guards the renderer's side against the same table and against the PHP constant each one
 * mirrors, so a renamed name on either side fails here instead of in a reactive round trip.
 */
const coreRoot = path.resolve(fixturesDir, "..");
const docPath = path.join(coreRoot, "docs/advanced/wire-protocol.mdx");
const present = statSync(docPath, { throwIfNoEntry: false })?.isFile() ?? false;

/** Each exported name constant of protocol.ts and the core constant it mirrors. */
const MIRRORS: Record<string, [file: string, constant: string]> = {
    REACTIVE_KEY: ["src/Page.php", "REACTIVE_KEY"],
    ANOTHER_KEY: ["src/Schema/Components/Form.php", "ANOTHER_KEY"],
    ACTION_SCOPE_PROP: ["src/Page.php", "ACTION_SCOPE_PROP"],
    FORM_SCOPE_PROP: ["src/Page.php", "FORM_SCOPE_PROP"],
    REACTIVE_ACTION: ["src/Page.php", "REACTIVE_ACTION_KEY"],
    REACTIVE_REGION: ["src/Page.php", "REACTIVE_REGION_KEY"],
    REACTIVE_RECORD: ["src/Page.php", "REACTIVE_RECORD_KEY"],
    REACTIVE_OUTER_RECORDS: ["src/Page.php", "REACTIVE_OUTER_RECORDS_KEY"],
    REACTIVE_FORM: ["src/Page.php", "REACTIVE_FORM_KEY"],
    REACTIVE_CALL: ["src/Page.php", "REACTIVE_CALL_KEY"],
    REACTIVE_PARENTS: ["src/Page.php", "REACTIVE_PARENTS_KEY"],
    REACTIVE_OPENING: ["src/Page.php", "REACTIVE_OPENING_KEY"],
    REACTIVE_MOUNTING: ["src/Page.php", "REACTIVE_MOUNTING_KEY"],
};

const exported: [string, string][] = Object.entries<unknown>(protocol).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : []));

describe.skipIf(!present)("the wire names in protocol.ts against core", () => {
    const table = new Set([...readFileSync(docPath, "utf8").matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]));

    it("holds a mirror row for every name constant it exports, and no other", () => {
        expect(exported.map(([name]) => name).sort()).toEqual(Object.keys(MIRRORS).sort());
    });

    it.each(exported)("%s is a name in the reserved-name table", (_constant, value) => {
        expect(table, `${value} is not a row of wire-protocol.mdx`).toContain(value);
    });

    it.each(exported)("%s equals the core constant it mirrors", (constant, value) => {
        const [file, phpConstant] = MIRRORS[constant]!;
        const source = readFileSync(path.join(coreRoot, file), "utf8");
        const declared = new RegExp(`const string ${phpConstant} = '([^']*)';`).exec(source);

        expect(declared, `${file} declares ${phpConstant}`).not.toBeNull();
        expect(value).toBe(declared![1]);
    });
});
