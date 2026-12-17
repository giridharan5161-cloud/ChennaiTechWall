// Add-User modal (#10). Creates a user account directly and assigns them to
// one or more workspaces / sub-branches (or makes them org_admin across an org).
import { api } from '../api.js';
import { t } from '../i18n.js';
import { mountBranchAccessPicker } from './branch-access-picker.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generatePassword(len = 16) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const arr = new Uint32Array(len);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[arr[i] % alphabet.length];
  return out;
}

function passwordByEmail() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return !!u && u.self_hosted === false && u.role !== 'platform_admin';
  } catch (_) { return false; }
}

export function addUserSuccessMessage(result) {
  const email = result && result.email;
  if (result && result.password_setup === 'emailed') return t('members.success.user_created_emailed', { email });
  if (result && result.password_setup === 'email_unavailable') return t('members.success.user_created_no_email', { email });
  return t('members.success.user_created', { email });
}

export function openAddUserModal(workspace, opts = {}) {
  const { onSuccess, mapError } = opts;
  const pickerMode = !(workspace && workspace.id);
  const byEmail = passwordByEmail();

  const title = pickerMode
    ? t('members.modal.add_user_title_generic')
    : t('members.modal.add_user_title', { workspace: esc(workspace.name) });

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:620px;width:95vw">
      <div class="modal-header">
        <h3>${esc(title)}</h3>
        <button class="btn-icon" type="button" data-add-close aria-label="${esc(t('common.close'))}">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="modal-body">
        <div class="form-group">
          <label for="addUserEmail">${esc(t('members.modal.email_label'))}</label>
          <input id="addUserEmail" type="email" class="input" placeholder="${esc(t('members.modal.email_placeholder'))}" style="width:100%" autocomplete="off" autocapitalize="off" spellcheck="false">
        </div>
        <div class="form-group">
          <label for="addUserName">${esc(t('members.modal.name_label'))}</label>
          <input id="addUserName" type="text" class="input" placeholder="${esc(t('members.modal.name_placeholder'))}" style="width:100%" autocomplete="off">
        </div>
        <div id="addUserPwSection">
          <div class="form-group">
            <label for="addUserPassword">${esc(t('members.modal.password_label'))}</label>
            <div style="display:flex;gap:8px">
              <input id="addUserPassword" type="text" class="input" placeholder="${esc(t('members.modal.password_placeholder'))}" style="flex:1" autocomplete="off" autocapitalize="off" spellcheck="false">
              <button class="btn btn-secondary" type="button" id="addUserGenerate" style="white-space:nowrap">${esc(t('members.modal.generate'))}</button>
            </div>
          </div>
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;margin-bottom:12px">
            <input id="addUserMustChange" type="checkbox" checked>
            <span>${esc(t('members.modal.must_change_label'))}</span>
          </label>
        </div>
        <p id="addUserByEmailNote" style="display:none;font-size:13px;color:var(--text-secondary);margin:0 0 12px">${esc(t('members.modal.password_by_email'))}</p>
        <div class="form-group">
          <label>${esc(t('members.modal.workspace_label'))}</label>
          <div id="addUserBranches">
            <div style="color:var(--text-muted);font-size:13px">${esc(t('members.modal.workspace_loading'))}</div>
          </div>
        </div>
        <div id="addUserError" style="display:none;color:var(--danger);font-size:13px;margin-top:8px"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" type="button" data-add-close>${esc(t('members.modal.cancel'))}</button>
        <button class="btn btn-primary" type="button" id="addUserSubmit">${esc(t('members.modal.create'))}</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const emailInput = overlay.querySelector('#addUserEmail');
  const nameInput = overlay.querySelector('#addUserName');
  const pwSection = overlay.querySelector('#addUserPwSection');
  const byEmailNote = overlay.querySelector('#addUserByEmailNote');
  if (byEmail) {
    pwSection.style.display = 'none';
    byEmailNote.style.display = 'block';
  }
  const pwInput = overlay.querySelector('#addUserPassword');
  const genBtn = overlay.querySelector('#addUserGenerate');
  const mustChange = overlay.querySelector('#addUserMustChange');
  const branchHost = overlay.querySelector('#addUserBranches');
  const errorEl = overlay.querySelector('#addUserError');
  const submitBtn = overlay.querySelector('#addUserSubmit');
  emailInput.focus();

  const initialAssignments = !pickerMode ? [{ workspaceId: workspace.id, role: 'workspace_editor' }] : [];
  let picker = mountBranchAccessPicker(branchHost, {
    workspaces: !pickerMode ? [{ id: workspace.id, name: workspace.name }] : [],
    initialAssignments,
    allowOrgAdmin: false,
    defaultRole: 'workspace_editor',
    maxHeight: '260px',
  });

  api.getMe()
    .then((me) => {
      const accessible = Array.isArray(me?.accessible_workspaces) ? me.accessible_workspaces : [];
      const assignable = accessible.filter((w) => w.can_admin);
      const editableOrgIds = new Set(
        assignable
          .filter((w) => me?.is_platform_admin || me?.operator_workspace_admin || w.can_view_org_members)
          .map((w) => w.organization_id)
          .filter(Boolean)
      );
      const wsList = assignable.length ? assignable : (!pickerMode ? [{ id: workspace.id, name: workspace.name }] : []);
      picker = mountBranchAccessPicker(branchHost, {
        workspaces: wsList,
        initialAssignments,
        allowOrgAdmin: editableOrgIds.size > 0,
        editableOrgIds,
        defaultRole: 'workspace_editor',
        maxHeight: '260px',
      });
    })
    .catch(() => { /* keep initial workspace when available */ });

  function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelectorAll('[data-add-close]').forEach(b => b.addEventListener('click', close));
  if (genBtn) genBtn.addEventListener('click', () => { pwInput.value = generatePassword(); pwInput.type = 'text'; });

  function showError(msg) { errorEl.textContent = msg; errorEl.style.display = 'block'; }

  async function submit() {
    errorEl.style.display = 'none';
    const email = emailInput.value.trim().toLowerCase();
    const name = nameInput.value.trim();
    const password = pwInput ? pwInput.value : '';
    const assignments = picker.getAssignments();
    const orgAdminOrgIds = picker.getOrgAdminIds();

    if (!email || !EMAIL_RE.test(email)) { showError(t('members.error.invalid_email')); emailInput.focus(); return; }
    if (!byEmail && (!password || password.length < 8)) { showError(t('members.error.password_min_8')); pwInput.focus(); return; }
    if (!assignments.length && !orgAdminOrgIds.length) {
      showError(t('branch_picker.pick_required'));
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = t('members.modal.creating');
    try {
      const payload = byEmail
        ? { email, name, assignments, orgAdminOrgIds }
        : { email, name, password, mustChangePassword: mustChange.checked, assignments, orgAdminOrgIds };
      const result = await api.adminCreateUser(payload);
      close();
      if (typeof onSuccess === 'function') {
        try { onSuccess(result); }
        catch (e) { console.error('add-user modal onSuccess threw:', e); }
      }
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = t('members.modal.create');
      const msg = (typeof mapError === 'function')
        ? mapError(err)
        : (err?.message || t('members.error.mutation_generic', { error: '' }));
      showError(msg);
    }
  }

  submitBtn.addEventListener('click', submit);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}
