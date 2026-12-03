/** A table's entry for a name from the wire, own members only: "constructor" or "toString" is a name nobody declared, not Object's method. */
export function ownEntry<T>(table: Readonly<Record<string, T>>, name: string): T | undefined {
    return Object.hasOwn(table, name) ? table[name] : undefined;
}
