import { t } from '../i18n.js';
import { orderWorkspaceTree, descendantIds } from '../lib/workspace-tree.js';

const WORKSPACE_ROLES = ['workspace_viewer', 'workspace_editor', 'workspace_admin'];

/**
 * Render an interactive multi-workspace / sub-branch tree picker with optional
 * per-organization "Org Admin (All workspaces)" toggles, parent->sub-branch
 * cascade selection, search filter, and bulk role application.
 * Built strictly with DOM APIs so user/workspace names never hit innerHTML.
 */
export function mountBranchAccessPicker(container, opts = {}) {
  const {
    workspaces = [],
    initialAssignments = [],
    orgRoles = [],
    allowOrgAdmin = false,
    editableOrgIds = null,
    defaultRole = 'workspace_editor',
    showSearch = true,
    showBulkRole = true,
    maxHeight = '320px',
  } = opts;

  let wsList = Array.isArray(workspaces) ? workspaces.slice() : [];
  const selected = new Map();
  if (initialAssignments instanceof Map) {
    for (const [k, v] of initialAssignments.entries()) if (v) selected.set(k, v);
  } else if (Array.isArray(initialAssignments)) {
    for (const a of initialAssignments) {
      const id = a?.workspace_id || a?.workspaceId || a?.id;
      if (id && a?.role) selected.set(id, a.role);
    }
  }

  const orgState = new Map(); // orgId -> 'org_owner' | 'org_admin' | 'org_member'
  if (orgRoles instanceof Map) {
    for (const [k, v] of orgRoles.entries()) if (v) orgState.set(k, v);
  } else if (Array.isArray(orgRoles)) {
    for (const r of orgRoles) {
      if (r?.organization_id && r?.role) orgState.set(r.organization_id, r.role);
    }
  }

  let filterText = '';
  let bulkRole = WORKSPACE_ROLES.includes(defaultRole) ? defaultRole : 'workspace_editor';

  container.textContent = '';
  const root = document.createElement('div');
  root.style.cssText = 'display:flex;flex-direction:column;gap:8px';
  container.appendChild(root);

  // Toolbar
  const toolbar = document.createElement('div');
  toolbar.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center';
  root.appendChild(toolbar);

  let filterInput = null;
  if (showSearch) {
    filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'input';
    filterInput.placeholder = t('branch_picker.search');
    filterInput.style.cssText = 'flex:1;min-width:140px;font-size:12px;padding:5px 8px';
    filterInput.autocomplete = 'off';
    filterInput.addEventListener('input', () => {
      filterText = (filterInput.value || '').trim().toLowerCase();
      renderRows();
    });
    toolbar.appendChild(filterInput);
  }

  if (showBulkRole) {
    const bulkSel = document.createElement('select');
    bulkSel.className = 'input';
    bulkSel.style.cssText = 'width:auto;font-size:12px;padding:5px 8px';
    bulkSel.setAttribute('aria-label', t('branch_picker.bulk_role'));
    for (const r of WORKSPACE_ROLES) {
      const opt = document.createElement('option');
      opt.value = r;
      opt.textContent = t('members.role.' + r);
      opt.selected = r === bulkRole;
      bulkSel.appendChild(opt);
    }
    bulkSel.addEventListener('change', () => {
      bulkRole = bulkSel.value;
      for (const k of selected.keys()) selected.set(k, bulkRole);
      renderRows();
    });
    toolbar.appendChild(bulkSel);
  }

  const selAllBtn = document.createElement('button');
  selAllBtn.type = 'button';
  selAllBtn.className = 'btn btn-secondary btn-sm';
  selAllBtn.textContent = t('branch_picker.select_all');
  selAllBtn.addEventListener('click', () => {
    for (const w of visibleWorkspaces()) selected.set(w.id, selected.get(w.id) || bulkRole);
    renderRows();
  });
  toolbar.appendChild(selAllBtn);

  const clrAllBtn = document.createElement('button');
  clrAllBtn.type = 'button';
  clrAllBtn.className = 'btn btn-secondary btn-sm';
  clrAllBtn.textContent = t('branch_picker.clear_all');
  clrAllBtn.addEventListener('click', () => {
    for (const w of visibleWorkspaces()) selected.delete(w.id);
    renderRows();
  });
  toolbar.appendChild(clrAllBtn);

  const listBox = document.createElement('div');
  listBox.style.cssText = `display:flex;flex-direction:column;gap:6px;max-height:${maxHeight};overflow-y:auto;padding-right:2px`;
  root.appendChild(listBox);

  function visibleWorkspaces() {
    if (!filterText) return wsList;
    return wsList.filter((w) => `${w.organization_name || ''} ${w._pathLabel || w.name}`.toLowerCase().includes(filterText));
  }

  function groupByOrg(items) {
    const groups = new Map();
    for (const w of items) {
      const oid = w.organization_id || '__default__';
      if (!groups.has(oid)) groups.set(oid, { id: oid, name: w.organization_name || '', items: [] });
      groups.get(oid).items.push(w);
    }
    return [...groups.values()];
  }

  function renderRows() {
    listBox.textContent = '';
    if (!wsList.length) {
      const empty = document.createElement('p');
      empty.style.cssText = 'color:var(--text-muted);font-size:13px;margin:4px 0';
      empty.textContent = t('branch_picker.empty');
      listBox.appendChild(empty);
      return;
    }

    const visIds = new Set(visibleWorkspaces().map((w) => w.id));
    const orgGroups = groupByOrg(wsList);

    for (const grp of orgGroups) {
      const ordered = orderWorkspaceTree(grp.items);
      const shown = filterText ? ordered.filter((w) => visIds.has(w.id)) : ordered;
      if (!shown.length) continue;

      const canGrantOrg = allowOrgAdmin
        && grp.id !== '__default__'
        && (!editableOrgIds || editableOrgIds.has(grp.id));

      if (orgGroups.length > 1 || canGrantOrg || grp.name) {
        const orgBar = document.createElement('div');
        orgBar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;background:var(--bg-secondary);border-radius:6px;margin-top:4px';

        const orgNameEl = document.createElement('span');
        orgNameEl.style.cssText = 'font-size:12px;font-weight:600;color:var(--text-secondary)';
        orgNameEl.textContent = grp.name || t('switcher.organization');
        orgBar.appendChild(orgNameEl);

        if (canGrantOrg) {
          const curOrgRole = orgState.get(grp.id) || 'org_member';
          const lbl = document.createElement('label');
          lbl.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;color:var(--text-primary)';
          const chk = document.createElement('input');
          chk.type = 'checkbox';
          chk.checked = curOrgRole === 'org_admin' || curOrgRole === 'org_owner';
          chk.disabled = curOrgRole === 'org_owner';
          chk.addEventListener('change', () => {
            orgState.set(grp.id, chk.checked ? 'org_admin' : 'org_member');
          });
          lbl.appendChild(chk);
          lbl.appendChild(document.createTextNode(
            curOrgRole === 'org_owner' ? t('branch_picker.org_owner_all') : t('branch_picker.org_admin_all')
          ));
          orgBar.appendChild(lbl);
        }
        listBox.appendChild(orgBar);
      }

      const childrenMap = new Map();
      for (const w of grp.items) {
        if (w.parent_workspace_id) {
          childrenMap.set(w.parent_workspace_id, (childrenMap.get(w.parent_workspace_id) || 0) + 1);
        }
      }

      for (const w of shown) {
        const isChecked = selected.has(w.id);
        const rowRole = selected.get(w.id) || bulkRole;

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px';
        row.style.paddingLeft = `${8 + Number(w._depth || 0) * 16}px`;

        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex;align-items:center;gap:8px;flex:1;min-width:0;cursor:pointer;font-size:13px';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = isChecked;

        const textSpan = document.createElement('span');
        textSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
        textSpan.textContent = (w._depth > 0 ? '\u21B3 ' : '') + w.name;
        lbl.appendChild(chk);
        lbl.appendChild(textSpan);
        row.appendChild(lbl);

        if (childrenMap.has(w.id)) {
          const subBtn = document.createElement('button');
          subBtn.type = 'button';
          subBtn.className = 'btn btn-secondary btn-sm';
          subBtn.style.cssText = 'font-size:11px;padding:2px 6px;white-space:nowrap';
          subBtn.textContent = t('branch_picker.include_sub');
          subBtn.addEventListener('click', () => {
            const subtree = descendantIds(grp.items, w.id);
            const allPicked = [...subtree].every((id) => selected.has(id));
            for (const id of subtree) {
              if (allPicked) selected.delete(id);
              else selected.set(id, selected.get(id) || rowRole);
            }
            renderRows();
          });
          row.appendChild(subBtn);
        }

        const roleSel = document.createElement('select');
        roleSel.className = 'input';
        roleSel.style.cssText = 'width:auto;font-size:12px;padding:4px 8px';
        roleSel.disabled = !isChecked;
        for (const r of WORKSPACE_ROLES) {
          const opt = document.createElement('option');
          opt.value = r;
          opt.textContent = t('members.role.' + r);
          opt.selected = r === rowRole;
          roleSel.appendChild(opt);
        }

        chk.addEventListener('change', () => {
          if (chk.checked) {
            selected.set(w.id, roleSel.value || bulkRole);
            roleSel.disabled = false;
          } else {
            selected.delete(w.id);
            roleSel.disabled = true;
          }
        });
        roleSel.addEventListener('change', () => {
          if (chk.checked) selected.set(w.id, roleSel.value);
        });

        row.appendChild(roleSel);
        listBox.appendChild(row);
      }
    }
  }

  renderRows();

  return {
    getAssignments() {
      return [...selected.entries()].map(([workspaceId, role]) => ({ workspaceId, role }));
    },
    getOrgAdminIds() {
      const out = [];
      for (const [oid, role] of orgState.entries()) {
        if (role === 'org_admin' || role === 'org_owner') out.push(oid);
      }
      return out;
    },
    setData({ workspaces: nextWs, assignments, orgRoles: nextOrgRoles }) {
      if (Array.isArray(nextWs)) wsList = nextWs.slice();
      if (assignments) {
        selected.clear();
        if (assignments instanceof Map) {
          for (const [k, v] of assignments.entries()) if (v) selected.set(k, v);
        } else if (Array.isArray(assignments)) {
          for (const a of assignments) {
            const id = a?.workspace_id || a?.workspaceId || a?.id;
            if (id && a?.role) selected.set(id, a.role);
          }
        }
      }
      if (nextOrgRoles) {
        orgState.clear();
        if (nextOrgRoles instanceof Map) {
          for (const [k, v] of nextOrgRoles.entries()) if (v) orgState.set(k, v);
        } else if (Array.isArray(nextOrgRoles)) {
          for (const r of nextOrgRoles) {
            if (r?.organization_id && r?.role) orgState.set(r.organization_id, r.role);
          }
        }
      }
      renderRows();
    },
  };
}
