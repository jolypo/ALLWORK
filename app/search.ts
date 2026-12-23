// Match names without changing their stored spelling or display.
export function normalizeSearch(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u0640\u064b-\u065f\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[٠-٩]/g, (n) => String(n.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (n) => String(n.charCodeAt(0) - 1776))
    .trim()
    .replace(/\s+/g, " ");
}
export function matcher(query: string) {
  const words = normalizeSearch(query).split(" ");
  return (value: string) => {
    const text = normalizeSearch(value);
    return words.every((w) => text.includes(w));
  };
}

// Build the subtree from the current account's authorized directory list only.
export function folderScope(dirs: Record<string, any>[], root: string) {
  const edges = new Map<string, string[]>();
  for (const dir of dirs) {
    const key = dir.parent || "";
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key)!.push(dir.id);
  }
  const scope = new Set([root]);
  scope.forEach((id) => {
    for (const child of edges.get(id) || []) scope.add(child);
  });
  return scope;
}
