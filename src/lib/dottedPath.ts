type Bag = Record<string, unknown>;

/**
 * A segment is an own member or nothing: "__proto__", "constructor" and "prototype" are names
 * nobody declared, not the prototype chain (as ownEntry reads a wire name). A write makes it an
 * own data property, so the chain is never walked into or assigned.
 */
function ownMember(object: Bag, segment: string): unknown {
    // Read before asking, so a reactive object tracks the key even while it is absent.
    const value = object[segment];

    return Object.hasOwn(object, segment) ? value : undefined;
}

function defineMember(object: Bag, segment: string, value: unknown): void {
    // Only `__proto__` has a setter to step around; defining any other key would skip a reactive
    // object's set trap, and nothing reading it would hear of the write.
    if (segment === "__proto__") {
        Object.defineProperty(object, segment, { value, writable: true, enumerable: true, configurable: true });
    } else {
        object[segment] = value;
    }
}

/** What `root` holds at `path`, undefined once a segment leaves an object. */
export function getPath(root: unknown, path: readonly string[]): unknown {
    let current = root;

    for (const segment of path) {
        if (typeof current !== "object" || current === null) {
            return undefined;
        }

        current = ownMember(current as Bag, segment);
    }

    return current;
}

/** Writes `value` at `path`, making an object of any missing or scalar step on the way. */
export function setPath(root: Bag, path: readonly string[], value: unknown): void {
    let current = root;

    for (const segment of path.slice(0, -1)) {
        const next = ownMember(current, segment);

        if (typeof next === "object" && next !== null) {
            current = next as Bag;
        } else {
            const made: Bag = {};

            defineMember(current, segment, made);
            current = made;
        }
    }

    const last = path[path.length - 1];

    if (last !== undefined) {
        defineMember(current, last, value);
    }
}

/** A flat seed the way a body posts it: `team.name` nests, as useForm's data() nests it. */
export function nestDotted(flat: Bag): Bag {
    const nested: Bag = {};

    for (const [name, value] of Object.entries(flat)) {
        setPath(nested, name.split("."), value);
    }

    return nested;
}
