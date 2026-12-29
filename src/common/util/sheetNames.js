// What Excel accepts as worksheet names: none of * ? : \ / [ ], no quote at an end, at most 31 characters, and each
// name once, whatever its case. Device names such as "Anarchist:in 2 · Ping" break all of these.
const LIMIT = 31;

const clean = (title) =>
  String(title)
    .replace(/[*?:/\\[\]]/g, '-')
    .slice(0, LIMIT)
    .replace(/^'|'$/g, '')
    .trim() || 'Sheet';

/** A valid, distinct worksheet name for each title, in order. */
export const sheetNames = (titles) => {
  const used = new Set(['history']);
  return titles.map((title) => {
    const base = clean(title);
    let name = base;
    for (let count = 2; used.has(name.toLowerCase()); count += 1) {
      const suffix = ` (${count})`;
      name = `${base.slice(0, LIMIT - suffix.length)}${suffix}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
};
