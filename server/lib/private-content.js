'use strict';

/**
 * Helpers for public vs private content ownership and automatic cleanup.
 *
 * - Private content belongs to a specific device and/or playlist and is hidden
 *   from the shared Content Library and other devices/playlists.
 * - When removed from its playlist (with no remaining references) or when its
 *   owning device/playlist is deleted, its row and files are purged via
 *   routes/content.js purgeContentRow so nothing is orphaned on disk.
 */

function isPrivateBlockedForTarget(content, { playlistId = null, deviceId = null } = {}) {
  if (!content || content.visibility !== 'private') return false;
  if (playlistId && content.private_playlist_id && content.private_playlist_id === playlistId) return false;
  if (deviceId && content.private_device_id && content.private_device_id === deviceId) return false;
  return true;
}

function purgePrivateIfOrphaned(db, contentId) {
  if (!contentId) return [];
  const row = db.prepare('SELECT * FROM content WHERE id = ?').get(contentId);
  if (!row || row.visibility !== 'private') return [];
  const refs = db.prepare('SELECT COUNT(*) AS n FROM playlist_items WHERE content_id = ?').get(contentId).n;
  if (refs > 0) return [];
  const { purgeContentRow } = require('../routes/content');
  return db.transaction(() => purgeContentRow(row))();
}

function purgePrivateForOwner(db, { deviceId = null, playlistId = null } = {}) {
  const clauses = [];
  const params = [];
  if (deviceId) { clauses.push('private_device_id = ?'); params.push(deviceId); }
  if (playlistId) { clauses.push('private_playlist_id = ?'); params.push(playlistId); }
  if (!clauses.length) return [];
  const rows = db.prepare(`SELECT * FROM content WHERE visibility = 'private' AND (${clauses.join(' OR ')})`).all(...params);
  if (!rows.length) return [];
  const { purgeContentRow } = require('../routes/content');
  const affected = new Set();
  db.transaction(() => {
    for (const row of rows) {
      for (const d of purgeContentRow(row)) affected.add(d);
    }
  })();
  return [...affected];
}

module.exports = { isPrivateBlockedForTarget, purgePrivateIfOrphaned, purgePrivateForOwner };
