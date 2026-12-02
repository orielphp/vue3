import { reactiveNameOf } from "@/lib/formScan";
import type { OrielNode } from "@/protocol";

/**
 * Each sibling's vnode key: its own key, else its type, and a form what it posts to, counted among
 * its own kind. Vue then never hands an instance a node of another type or another form, whatever
 * is added or removed beside it.
 */
export function childKeys(children: readonly OrielNode[]): string[] {
    const seen = new Map<string, number>();

    return children.map((child) => {
        // A wire null is no key.
        if (typeof child.key === "string") {
            return child.key;
        }

        const kind = child.type === "form" ? `form:${reactiveNameOf(child) ?? ""}` : child.type;
        const nth = seen.get(kind) ?? 0;
        seen.set(kind, nth + 1);

        return `${kind}#${nth}`;
    });
}
