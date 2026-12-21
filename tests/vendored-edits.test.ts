import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";

/**
 * The vendored-edit registry. `src/components/ui/**` stays byte-identical to its shadcn-vue
 * source, and any unavoidable edit must be comment-marked, listed and justified: this list is
 * the listing and this file the guard. A re-vendor overwrites the file and drops the edit, so
 * the suite fails red instead.
 *
 * `marker` identifies the edit; `proof` is what the edit does, because a comment can survive an
 * edit that no longer works.
 */
const REGISTRY = [
  {
    file: "src/components/ui/calendar/Calendar.vue",
    marker: "oriel edit (ADR-0027 date amendment)",
    ground: "accessibility",
    proof: ['aria-label="Month"', 'aria-label="Year"', 'data-slot="calendar"\n    role="group"'],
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
  {
    file: "src/components/ui/native-select/NativeSelect.vue",
    marker: "oriel edit (ADR-0085)",
    ground: "channel",
    proof: ['class="group/native-select relative w-fit has-[select:disabled]:opacity-50"', "disabled:cursor-not-allowed', props.class)\""],
  },
  {
    file: "src/components/ui/button/index.ts",
    marker: "oriel edit (ADR-0149 amendment)",
    ground: "host-root",
    proof: ["px-2.5 text-[calc(var(--spacing)*3.2)] in-data-[slot=button-group]"],
  },
  {
    file: "src/components/ui/sidebar/SidebarProvider.vue",
    marker: "oriel edit (defect repair)",
    ground: "defect-repair",
    proof: ["${SIDEBAR_COOKIE_NAME}=${value}; path=/"],
  },
  {
    file: "src/components/ui/calendar/CalendarHeadCell.vue",
    marker: "oriel edit (ADR-0149 amendment)",
    ground: "host-root",
    proof: ["font-normal text-[calc(var(--spacing)*3.2)]"],
  },
  {
    file: "src/components/ui/alert-dialog/AlertDialogTitle.vue",
    marker: "oriel edit (ADR-0177 amendment)",
    ground: "defect-repair",
    proof: ["group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2"],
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

  // A third ground: a literal rem size, which draws at a host's root size rather than the
  // theme's, restated in spacing steps. A fourth, defect repair: a functional defect the source
  // ships, repaired when a test fails without the edit, such as writing the previous value where
  // the one being set belongs.
  it("permits an edit on one of four grounds only", () => {
    for (const { ground } of REGISTRY) {
      expect(["channel", "accessibility", "host-root", "defect-repair"]).toContain(ground);
    }
  });
});
