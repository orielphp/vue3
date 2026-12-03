type Bag = Record<string, unknown>;

/** What `root` holds at `path`, undefined once a segment leaves an object. */
export function getPath(root: unknown, path: readonly string[]): unknown {
    let current = root;

    for (const segment of path) {
        if (typeof current !== "object" || current === null) {
            return undefined;
        }

        current = (current as Bag)[segment];
    }

    return current;
}

/** Writes `value` at `path`, making an object of any missing or scalar step on the way. */
export function setPath(root: Bag, path: readonly string[], value: unknown): void {
    let current = root;

    for (const segment of path.slice(0, -1)) {
        const next = current[segment];

        if (typeof next !== "object" || next === null) {
            current[segment] = {};
        }

        current = current[segment] as Bag;
    }

    const last = path[path.length - 1];

    if (last !== undefined) {
        current[last] = value;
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
