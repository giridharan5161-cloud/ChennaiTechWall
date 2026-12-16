/*
 * Shared branch/workspace hierarchy helpers (parent_workspace_id tree).
 * Builds deterministic indented order and human-readable paths (e.g. "NICO_omr / Front Office")
 * without mutating the source array.
 */

export function orderWorkspaceTree(list, { idKey = 'id', parentKey = 'parent_workspace_id', nameKey = 'name' } = {}) {
  const items = Array.isArray(list) ? list : [];
  const byId = new Map(items.map((w) => [w[idKey], w]));
  const children = new Map();
  const roots = [];
  for (const w of items) {
    const pid = w[parentKey];
    if (pid && pid !== w[idKey] && byId.has(pid)) {
      if (!children.has(pid)) children.set(pid, []);
      children.get(pid).push(w);
    } else {
      roots.push(w);
    }
  }
  const byName = (a, b) => String(a[nameKey] || '').localeCompare(String(b[nameKey] || ''));
  roots.sort(byName);
  for (const arr of children.values()) arr.sort(byName);

  const out = [];
  const seen = new Set();
  function walk(node, depth, chain) {
    if (!node || seen.has(node[idKey])) return;
    seen.add(node[idKey]);
    const nextChain = [...chain, String(node[nameKey] || '')];
    out.push({
      ...node,
      _depth: depth,
      _pathLabel: nextChain.join(' / '),
      _hasChildren: (children.get(node[idKey]) || []).length > 0,
    });
    for (const c of children.get(node[idKey]) || []) walk(c, depth + 1, nextChain);
  }
  for (const r of roots) walk(r, 0, []);
  for (const w of items) if (!seen.has(w[idKey])) walk(w, 0, []);
  return out;
}

export function descendantIds(list, rootId, { idKey = 'id', parentKey = 'parent_workspace_id' } = {}) {
  const kids = new Map();
  for (const w of Array.isArray(list) ? list : []) {
    const p = w[parentKey];
    if (!p) continue;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(w[idKey]);
  }
  const out = new Set([rootId]);
  const q = [rootId];
  while (q.length) {
    const cur = q.shift();
    for (const k of kids.get(cur) || []) {
      if (!out.has(k)) { out.add(k); q.push(k); }
    }
  }
  return out;
}

export function workspacePathMap(list, opts) {
  const ordered = orderWorkspaceTree(list, opts);
  return new Map(ordered.map((w) => [w[(opts && opts.idKey) || 'id'], w]));
}
