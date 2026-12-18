'use strict';

// Runtime public sign-up toggle (GET/PUT /api/admin/registration-policy).
// Persisted in app_settings so Platform Admin can turn self-registration on/off
// from the Admin GUI without editing env vars or restarting the server.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startServer } = require('./helpers/web-player-e2e');

let srv;

async function req(method, p, { token, body } = {}) {
  const r = await fetch(srv.base + '/api' + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, body: json };
}

before(async () => {
  srv = await startServer('reg-policy');
});
after(() => { if (srv) srv.stop(); });

test('platform admin can toggle public registration live without restart; non-admin gets 403', { timeout: 30000 }, async () => {
  // Create a regular user via main admin first
  const userEmail = `member-${crypto.randomBytes(3).toString('hex')}@x.test`;
  const me = await srv.api('GET', '/auth/me');
  const created = await req('POST', '/admin/users', {
    token: srv.token,
    body: { email: userEmail, password: 'Password123', workspaceId: me.current_workspace_id, role: 'workspace_admin' },
  });
  assert.equal(created.status, 201);
  const login = await req('POST', '/auth/login', { body: { email: userEmail, password: 'Password123' } });
  assert.equal(login.status, 200);
  const userToken = login.body.token;

  // Non-platform-admin is denied
  assert.equal((await req('GET', '/admin/registration-policy', { token: userToken })).status, 403);
  assert.equal((await req('PUT', '/admin/registration-policy', { token: userToken, body: { disable_registration: true } })).status, 403);

  // Initially open in NODE_ENV=test
  assert.equal((await req('GET', '/admin/registration-policy', { token: srv.token })).body.disable_registration, false);
  assert.equal((await req('GET', '/auth/config')).body.registration_enabled, true);

  // Turn OFF via admin GUI endpoint -> immediately blocks /auth/config & /auth/register
  const closed = await req('PUT', '/admin/registration-policy', { token: srv.token, body: { disable_registration: true } });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.disable_registration, true);
  assert.equal((await req('GET', '/auth/config')).body.registration_enabled, false);
  const blocked = await req('POST', '/auth/register', { body: { email: `stranger-${crypto.randomBytes(3).toString('hex')}@x.test`, password: 'Password123' } });
  assert.equal(blocked.status, 403);

  // Turn back ON via admin GUI endpoint -> immediately reopens
  const reopened = await req('PUT', '/admin/registration-policy', { token: srv.token, body: { disable_registration: false } });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.body.disable_registration, false);
  assert.equal((await req('GET', '/auth/config')).body.registration_enabled, true);
});
