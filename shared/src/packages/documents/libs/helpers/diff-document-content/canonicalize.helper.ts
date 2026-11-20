// JSON with the keys of every object sorted and undefined values left out,
// so two nodes are equal exactly when their canonical strings are. Strings
// of objects are remembered (the nodes are never mutated during a diff).
const canonicalize = (
  value: unknown,
  cache: WeakMap<object, string>,
): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }

  const cached = cache.get(value);

  if (cached !== undefined) {
    return cached;
  }

  let result: string;

  if (Array.isArray(value)) {
    result = `[${value.map((item) => canonicalize(item, cache)).join(",")}]`;
  } else {
    const parts: string[] = [];
    const entries = Object.entries(value).sort(([first], [second]) => {
      return first < second ? -1 : first > second ? 1 : 0;
    });

    for (const [key, item] of entries) {
      if (item !== undefined) {
        parts.push(`${JSON.stringify(key)}:${canonicalize(item, cache)}`);
      }
    }

    result = `{${parts.join(",")}}`;
  }

  cache.set(value, result);

  return result;
};

export { canonicalize };
