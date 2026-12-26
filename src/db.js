const { DatabaseSync } = require('node:sqlite');
const path = require('path');

function createDb(dbPath = path.join(__dirname, '..', 'reservations.db')) {
  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL CHECK(category IN ('vr', 'tablet', 'laptop')),
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'maintenance'))
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_name TEXT NOT NULL,
      teacher_email TEXT DEFAULT '',
      purpose TEXT DEFAULT '',
      borrowed_at TEXT NOT NULL,
      return_at TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'returned', 'cancelled')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reservation_items (
      reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
      equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
      PRIMARY KEY (reservation_id, equipment_id)
    );
  `);

  const equipmentCount = db.prepare('SELECT COUNT(*) AS cnt FROM equipment').get().cnt;

  if (equipmentCount === 0) {
    const pad = (n) => String(n).padStart(2, '0');
    const items = [
      ...Array.from({ length: 10 }, (_, i) => ({
        category: 'vr',
        code: `VR-${pad(i + 1)}`,
        name: `Meta Quest 3 #${pad(i + 1)}`
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        category: 'tablet',
        code: `TAB-${pad(i + 1)}`,
        name: `Google Tablet #${pad(i + 1)}`
      })),
      ...Array.from({ length: 15 }, (_, i) => ({
        category: 'laptop',
        code: `NB-${pad(i + 1)}`,
        name: `Notebook #${pad(i + 1)}`
      }))
    ];

    const insertStmt = db.prepare(
      'INSERT INTO equipment (category, code, name) VALUES (?, ?, ?)'
    );
    db.exec('BEGIN');
    try {
      for (const item of items) {
        insertStmt.run(item.category, item.code, item.name);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return db;
}

module.exports = { createDb };
