import { t } from '../i18n.js';
import { api } from '../api.js';
import { orderWorkspaceTree, descendantIds } from '../lib/workspace-tree.js';
import { confirmDialog } from './library/dialog.js';

// Open an edit/delete modal for the given workspace. Uses the existing .modal-overlay
// / .modal / .modal-header / .modal-body / .modal-footer CSS classes. On
// successful save/delete, reloads the page (matches the workspace-switch flow).
export function openWorkspaceRenameModal(workspace, opts = {}) {
  const { workspaces = [], canDelete = false, currentId = null } = opts;
  const sameOrg = workspaces.filter((w) => !workspace.organization_id || w.organization_id === workspace.organization_id);
  const blockedIds = descendantIds(sameOrg, workspace.id);
  const parentCandidates = orderWorkspaceTree(sameOrg).filter((w) => !blockedIds.has(w.id));
  const hasChildren = sameOrg.some((w) => w.parent_workspace_id === workspace.id);
  const showDelete = canDelete && sameOrg.length > 1;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <div class="modal-header">
        <h3>${esc(t('switcher.rename'))}</h3>
        <button class="btn-icon" type="button" data-rename-close aria-label="${esc(t('common.close'))}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label for="renameWsName">${esc(t('switcher.create_name_label'))}</label>
          <input id="renameWsName" type="text" class="input" maxlength="80" value="${esc(workspace.name || '')}" style="width:100%">
        </div>
        <div class="form-group" id="renameWsParentGroup">
          <label for="renameWsParent">${esc(t('switcher.parent_label'))}</label>
          <select id="renameWsParent" class="input" style="width:100%"></select>
        </div>
        <div class="form-group">
          <label for="renameWsSlug">${esc(t('switcher.slug'))} <span style="color:var(--text-muted);font-weight:400">${esc(t('switcher.slug_optional'))}</span></label>
          <input id="renameWsSlug" type="text" class="input" maxlength="60" value="${esc(workspace.slug || '')}" placeholder="${esc(t('switcher.rename_slug_placeholder'))}" style="width:100%">
          <div style="color:var(--text-muted);font-size:11px;margin-top:4px">${esc(t('switcher.create_slug_hint'))}</div>
        </div>
        <div id="renameWsError" style="display:none;color:var(--danger);font-size:13px;margin-top:8px"></div>
      </div>
      <div class="modal-footer" style="justify-content:space-between">
        <div>
          <button class="btn btn-danger" type="button" id="renameWsDelete">${esc(t('switcher.delete_btn'))}</button>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-secondary" type="button" data-rename-close>${esc(t('common.cancel'))}</button>
          <button class="btn btn-primary" type="button" id="renameWsSave">${esc(t('common.save'))}</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const nameInput = overlay.querySelector('#renameWsName');
  const slugInput = overlay.querySelector('#renameWsSlug');
  const parentGroup = overlay.querySelector('#renameWsParentGroup');
  const parentSelect = overlay.querySelector('#renameWsParent');
  const deleteBtn = overlay.querySelector('#renameWsDelete');
  if (!parentCandidates.length && !workspace.parent_workspace_id) {
    parentGroup.style.display = 'none';
  } else {
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = t('switcher.parent_none');
    parentSelect.appendChild(noneOpt);
    for (const w of parentCandidates) {
      const prefix = w._depth > 0 ? '\u00A0\u00A0'.repeat(w._depth) + '↳ ' : '';
      const opt = document.createElement('option');
      opt.value = w.id;
      opt.textContent = prefix + w.name;
      if (w.id === workspace.parent_workspace_id) opt.selected = true;
      parentSelect.appendChild(opt);
    }
  }
  if (!showDelete) deleteBtn.style.display = 'none';
  const errorEl = overlay.querySelector('#renameWsError');
  const saveBtn = overlay.querySelector('#renameWsSave');
  nameInput.focus();
  nameInput.select();

  function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
  function onKey(e) {
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && (e.target === nameInput || e.target === slugInput)) save();
  }
  document.addEventListener('keydown', onKey);

  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelectorAll('[data-rename-close]').forEach(b => b.addEventListener('click', close));

  async function save() {
    errorEl.style.display = 'none';
    const name = nameInput.value.trim();
    const slug = slugInput.value.trim();
    if (!name) { showError(t('switcher.create_name_required')); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');
    try {
      const payload = { name, slug };
      if (parentSelect) payload.parent_workspace_id = parentSelect.value || null;
      await api.renameWorkspace(workspace.id, payload);
      window.location.reload();
    } catch (err) {
      saveBtn.disabled = false;
      saveBtn.textContent = t('common.save');
      showError(err.message || t('switcher.rename_failed'));
    }
  }
  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.style.display = 'block';
  }

  saveBtn.addEventListener('click', save);
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      errorEl.style.display = 'none';
      if (hasChildren) { showError(t('switcher.delete_has_children')); return; }
      const ok = await confirmDialog({
        message: t('switcher.delete_confirm', { name: workspace.name || '' }),
        confirmText: t('switcher.delete_btn'),
        danger: true,
      });
      if (!ok) return;
      deleteBtn.disabled = true;
      saveBtn.disabled = true;
      deleteBtn.textContent = t('switcher.deleting');
      try {
        await api.deleteWorkspace(workspace.id);
        if (currentId === workspace.id) {
          const fallback = sameOrg.find((w) => w.id !== workspace.id) || workspaces.find((w) => w.id !== workspace.id);
          if (fallback) {
            try {
              const sw = await api.switchWorkspace(fallback.id);
              if (sw && sw.token) localStorage.setItem('token', sw.token);
            } catch (_) { /* reload picks default */ }
          }
        }
        window.location.reload();
      } catch (err) {
        deleteBtn.disabled = false;
        saveBtn.disabled = false;
        deleteBtn.textContent = t('switcher.delete_btn');
        showError(err.message || t('switcher.delete_failed'));
      }
    });
  }
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
