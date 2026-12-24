import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function normalizeLimit(limit, fallback) {
  const num = Number(limit);
  return Number.isInteger(num) && num > 0 ? num : fallback;
}

function mapFavorite(row) {
  return {
    path: row.path,
    name: row.name,
    isDir: Boolean(row.is_dir),
    createdAt: row.created_at,
  };
}

function mapTrashItem(row) {
  return {
    id: row.id,
    originalPath: row.original_path,
    trashPath: row.trash_path,
    name: row.name,
    isDir: Boolean(row.is_dir),
    size: Number(row.size ?? 0),
    drive: row.drive,
    deletedAt: row.deleted_at,
  };
}

function mapActivity(row) {
  return {
    id: Number(row.id),
    action: row.action,
    path: row.path,
    detail: row.detail,
    clientIp: row.client_ip,
    createdAt: row.created_at,
  };
}

function mapRecent(row) {
  return {
    path: row.path,
    name: row.name,
    isDir: Boolean(row.is_dir),
    lastAction: row.last_action,
    accessedAt: row.accessed_at,
  };
}

/**
 * Opens (and initializes schema for) the SQLite database using built-in node:sqlite.
 * @param {string} dbPath
 */
export function createDb(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS favorites (
      path TEXT PRIMARY KEY COLLATE NOCASE,
      name TEXT NOT NULL,
      is_dir INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trash_items (
      id TEXT PRIMARY KEY,
      original_path TEXT NOT NULL,
      trash_path TEXT NOT NULL,
      name TEXT NOT NULL,
      is_dir INTEGER NOT NULL DEFAULT 0,
      size INTEGER NOT NULL DEFAULT 0,
      drive TEXT NOT NULL,
      deleted_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      path TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      client_ip TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recent_items (
      path TEXT PRIMARY KEY COLLATE NOCASE,
      name TEXT NOT NULL,
      is_dir INTEGER NOT NULL DEFAULT 0,
      last_action TEXT NOT NULL DEFAULT '',
      accessed_at TEXT NOT NULL
    );
  `);

  const stmts = {
    upsertFavorite: db.prepare(`
      INSERT INTO favorites (path, name, is_dir, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        name = excluded.name,
        is_dir = excluded.is_dir
    `),
    getFavorite: db.prepare('SELECT path, name, is_dir, created_at FROM favorites WHERE path = ?'),
    removeFavorite: db.prepare('DELETE FROM favorites WHERE path = ?'),
    listFavorites: db.prepare(
      'SELECT path, name, is_dir, created_at FROM favorites ORDER BY created_at DESC, path ASC',
    ),
    isFavorite: db.prepare('SELECT 1 AS found FROM favorites WHERE path = ? LIMIT 1'),

    insertTrash: db.prepare(`
      INSERT INTO trash_items (id, original_path, trash_path, name, is_dir, size, drive, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getTrash: db.prepare(
      'SELECT id, original_path, trash_path, name, is_dir, size, drive, deleted_at FROM trash_items WHERE id = ?',
    ),
    listTrash: db.prepare(
      'SELECT id, original_path, trash_path, name, is_dir, size, drive, deleted_at FROM trash_items ORDER BY deleted_at DESC, id DESC',
    ),
    deleteTrash: db.prepare('DELETE FROM trash_items WHERE id = ?'),
    clearTrash: db.prepare('DELETE FROM trash_items'),

    insertActivity: db.prepare(`
      INSERT INTO activity_logs (action, path, detail, client_ip, created_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    listActivity: db.prepare(
      'SELECT id, action, path, detail, client_ip, created_at FROM activity_logs ORDER BY id DESC LIMIT ?',
    ),

    upsertRecent: db.prepare(`
      INSERT INTO recent_items (path, name, is_dir, last_action, accessed_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET
        name = excluded.name,
        is_dir = excluded.is_dir,
        last_action = excluded.last_action,
        accessed_at = excluded.accessed_at
    `),
    getRecent: db.prepare(
      'SELECT path, name, is_dir, last_action, accessed_at FROM recent_items WHERE path = ?',
    ),
    listRecent: db.prepare(
      'SELECT path, name, is_dir, last_action, accessed_at FROM recent_items ORDER BY accessed_at DESC, path ASC LIMIT ?',
    ),
  };

  return {
    db,

    addFavorite(item) {
      const createdAt = item.createdAt || new Date().toISOString();
      const isDir = item.isDir ?? item.is_dir ? 1 : 0;
      stmts.upsertFavorite.run(item.path, item.name, isDir, createdAt);
      return mapFavorite(stmts.getFavorite.get(item.path));
    },

    removeFavorite(p) {
      const res = stmts.removeFavorite.run(p);
      return res.changes > 0;
    },

    listFavorites() {
      return stmts.listFavorites.all().map(mapFavorite);
    },

    isFavorite(p) {
      return Boolean(stmts.isFavorite.get(p));
    },

    addTrashItem(item) {
      const deletedAt = item.deletedAt || item.deleted_at || new Date().toISOString();
      const isDir = item.isDir ?? item.is_dir ? 1 : 0;
      const size = Number(item.size ?? 0);
      stmts.insertTrash.run(
        item.id,
        item.originalPath ?? item.original_path,
        item.trashPath ?? item.trash_path,
        item.name,
        isDir,
        size,
        item.drive,
        deletedAt,
      );
      return mapTrashItem(stmts.getTrash.get(item.id));
    },

    getTrashItem(id) {
      const row = stmts.getTrash.get(id);
      return row ? mapTrashItem(row) : null;
    },

    listTrashItems() {
      return stmts.listTrash.all().map(mapTrashItem);
    },

    deleteTrashItem(id) {
      const res = stmts.deleteTrash.run(id);
      return res.changes > 0;
    },

    clearTrashItems() {
      const res = stmts.clearTrash.run();
      return Number(res.changes);
    },

    logActivity({ action, path: itemPath = '', detail = '', clientIp = '', createdAt } = {}) {
      const ts = createdAt || new Date().toISOString();
      const res = stmts.insertActivity.run(action, itemPath, detail, clientIp, ts);
      return {
        id: Number(res.lastInsertRowid),
        action,
        path: itemPath,
        detail,
        clientIp,
        createdAt: ts,
      };
    },

    listActivity(limit = 100) {
      return stmts.listActivity.all(normalizeLimit(limit, 100)).map(mapActivity);
    },

    touchRecent({ path: itemPath, name, isDir = false, lastAction = '', accessedAt } = {}) {
      const ts = accessedAt || new Date().toISOString();
      stmts.upsertRecent.run(itemPath, name, isDir ? 1 : 0, lastAction, ts);
      return mapRecent(stmts.getRecent.get(itemPath));
    },

    listRecent(limit = 50) {
      return stmts.listRecent.all(normalizeLimit(limit, 50)).map(mapRecent);
    },

    close() {
      db.close();
    },
  };
}
