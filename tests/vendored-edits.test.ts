import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

/**
 * THE VENDORED-EDIT REGISTRY (ADR-0085 amendment).
 *
 * CLAUDE.md rule 2 keeps `src/components/ui/**` byte-identical to its
 * shadcn-vue source and says any unavoidable edit must be "comment-marked,
 * listed, and justified". This list is the LISTING, and this file is the
 * guard: a re-vendor (`npx shadcn-vue@latest add <name>`) overwrites the file
 * and silently drops the edit, so the suite has to fail red instead.
 *
 * `marker` identifies the edit. `proof` is the thing the edit actually does,
 * because a comment can survive an edit that no longer works.
 */
const REGISTRY = [
  {
    file: "src/components/ui/calendar/Calendar.vue",
    marker: "oriel edit (ADR-0027 date amendment)",
    ground: "accessibility",
    proof: ['aria-label="Month"', 'aria-label="Year"'],
  },
  {
    file: "src/components/ui/dialog/DialogContent.vue",
    marker: "oriel edit (ADR-0085)",
    ground: "channel",
    proof: ['overlayAttributes?: Record<string, unknown>', '<DialogOverlay v-bind="overlayAttributes" />'],
  },
  {
    file: "src/components/ui/sheet/SheetContent.vue",
    marker: "oriel edit (ADR-0085)",
    ground: "channel",
    proof: ['overlayAttributes?: Record<string, unknown>', '<SheetOverlay v-bind="overlayAttributes" />'],
  },
] as const;

const root = resolve(__dirname, "..");

const read = (file: string) => readFileSync(resolve(root, file), "utf8");

describe("the vendored-edit registry", () => {
  it.each(REGISTRY)("$file carries its marker", ({ file, marker }) => {
    expect(read(file)).toContain(marker);
  });

  it.each(REGISTRY)("$file still does what the edit is for", ({ file, proof }) => {
    const source = read(file);

    for (const fragment of proof) {
      expect(source).toContain(fragment);
    }
  });

  it("names every edited file, so an unregistered edit fails too", () => {
    const found = execFileSync("git", ["grep", "-l", "oriel edit", "--", "src/components/ui"], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean)
      .sort();

    expect(found).toEqual([...new Set(REGISTRY.map((entry) => entry.file))].sort());
  });

  it("permits an edit on one of two grounds only", () => {
    for (const { ground } of REGISTRY) {
      expect(["channel", "accessibility"]).toContain(ground);
    }
  });
});
