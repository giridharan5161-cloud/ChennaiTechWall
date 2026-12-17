// "Manage workspaces" modal for the platform Users admin page. Lets a platform
// admin assign multiple workspaces/sub-branches + roles and toggle org_admin
// across organizations in one tree checklist.
import { api } from '../api.js';
import { t } from '../i18n.js';
import { showToast } from '../components/toast.js';
import { mountBranchAccessPicker } from './branch-access-picker.js';

const STAFF_ROLES = ['platform_admin', 'superadmin', 'platform_operator'];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

// user: { id, name, email, role }; opts.onClose fires (once) if anything changed.
export function openManageWorkspacesModal(user, opts = {}) {
  const { onClose } = opts;
  const isStaff = STAFF_ROLES.includes(user.role);

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:640px;width:95vw">
      <div class="modal-header">
        <h3>${esc(t('manage_ws.title', { user: user.name || user.email }))}</h3>
        <button class="btn-icon" type="button" data-mws-close aria-label="${esc(t('common.close'))}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div class="modal-body">
        <p id="mwsStaffNote" style="display:none;font-size:12px;color:var(--text-muted);background:var(--bg-input);padding:8px 10px;border-radius:6px;margin-bottom:12px">${esc(t('manage_ws.staff_note'))}</p>
        <div id="mwsPickerHost" style="color:var(--text-muted);font-size:13px">${esc(t('common.loading'))}</div>
        <div id="mwsError" style="display:none;color:var(--danger);font-size:13px;margin-top:8px"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" type="button" data-mws-close>${esc(t('common.cancel'))}</button>
        <button class="btn btn-primary" type="button" id="mwsSaveBtn" disabled>${esc(t('manage_ws.save_changes'))}</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const staffNoteEl = overlay.querySelector('#mwsStaffNote');
  if (isStaff) staffNoteEl.style.display = 'block';
  const pickerHost = overlay.querySelector('#mwsPickerHost');
  const saveBtn = overlay.querySelector('#mwsSaveBtn');
  const errorEl = overlay.querySelector('#mwsError');

  let changed = false;
  let closed = false;
  let picker = null;

  function close() {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    if (changed && typeof onClose === 'function') {
      try { onClose(); } catch (e) { console.error('manage-workspaces onClose threw:', e); }
    }
  }
  function onKey(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
  overlay.querySelectorAll('[data-mws-close]').forEach(b => b.addEventListener('click', close));

  const showError = m => { errorEl.textContent = m; errorEl.style.display = 'block'; };
  const clearError = () => { errorEl.style.display = 'none'; };

  saveBtn.addEventListener('click', async () => {
    if (!picker) return;
    clearError();
    saveBtn.disabled = true;
    try {
      await api.adminSetUserWorkspacesBulk(user.id, {
        assignments: picker.getAssignments(),
        orgAdminOrgIds: picker.getOrgAdminIds(),
      });
      changed = true;
      showToast(t('manage_ws.saved'), 'success');
      close();
    } catch (e) {
      saveBtn.disabled = false;
      showError(e.message || t('platform.load_failed'));
    }
  });

  (async () => {
    try {
      const [mem, orgRoles, me] = await Promise.all([
        api.adminGetUserWorkspaces(user.id),
        api.adminGetUserOrgRoles(user.id).catch(() => []),
        api.getMe().catch(() => ({})),
      ]);
      const allWs = Array.isArray(me?.accessible_workspaces) ? me.accessible_workspaces.slice() : [];
      picker = mountBranchAccessPicker(pickerHost, {
        workspaces: allWs,
        initialAssignments: Array.isArray(mem) ? mem : [],
        orgRoles: Array.isArray(orgRoles) ? orgRoles : [],
        allowOrgAdmin: true,
        defaultRole: 'workspace_editor',
        maxHeight: '360px',
      });
      saveBtn.disabled = false;
    } catch (e) {
      pickerHost.textContent = e.message || t('platform.load_failed');
      pickerHost.style.color = 'var(--danger)';
    }
  })();
}
