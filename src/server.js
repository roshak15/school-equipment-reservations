const express = require('express');
const path = require('path');
const { createDb } = require('./db');

const PORT = process.env.PORT || 3000;

function createApp(dbPath) {
  const app = express();
  const db = createDb(dbPath);

  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.locals.db = db;

  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/equipment', (req, res) => {
    const { borrowed_at, return_at } = req.query;
    const now = new Date().toISOString();
    const checkStart = borrowed_at || now;
    const checkEnd = return_at || now;

    const rows = db.prepare(`
      SELECT e.id, e.category, e.code, e.name, e.status
      FROM equipment e
      ORDER BY CASE e.category WHEN 'vr' THEN 1 WHEN 'tablet' THEN 2 ELSE 3 END, e.code
    `).all();

    const conflictStmt = db.prepare(`
      SELECT r.id, r.teacher_name, r.borrowed_at, r.return_at
      FROM reservation_items ri
      JOIN reservations r ON r.id = ri.reservation_id
      WHERE ri.equipment_id = ?
        AND r.status = 'active'
        AND r.borrowed_at < ?
        AND r.return_at > ?
      ORDER BY r.borrowed_at ASC
      LIMIT 1
    `);

    const equipment = rows.map((item) => {
      const conflict = borrowed_at && return_at
        ? conflictStmt.get(item.id, checkEnd, checkStart)
        : conflictStmt.get(item.id, now, now);

      return {
        ...item,
        is_available: item.status === 'active' && !conflict,
        current_reservation: conflict || null
      };
    });

    res.json({ equipment });
  });

  app.post('/api/equipment', (req, res) => {
    const { category, code, name } = req.body || {};
    if (
      !['vr', 'tablet', 'laptop'].includes(category) ||
      typeof code !== 'string' || !code.trim() ||
      typeof name !== 'string' || !name.trim()
    ) {
      return res.status(400).json({ error: 'Neplatný vstup: zadejte kategorii, kód a název.' });
    }

    try {
      const result = db
        .prepare('INSERT INTO equipment (category, code, name) VALUES (?, ?, ?)')
        .run(category, code.trim(), name.trim());
      const item = db
        .prepare('SELECT * FROM equipment WHERE id = ?')
        .get(Number(result.lastInsertRowid));
      return res.status(201).json({ item });
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Zařízení s tímto kódem již existuje.' });
      }
      return res.status(500).json({ error: 'Chyba databáze.' });
    }
  });

  app.patch('/api/equipment/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Neplatné ID zařízení.' });
    }

    const { status, name } = req.body || {};
    const updates = [];
    const params = [];

    if (status !== undefined) {
      if (!['active', 'maintenance'].includes(status)) {
        return res.status(400).json({ error: 'Neplatný stav zařízení.' });
      }
      updates.push('status = ?');
      params.push(status);
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Neplatný název zařízení.' });
      }
      updates.push('name = ?');
      params.push(name.trim());
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'Nebyla zadána žádná pole k úpravě.' });
    }

    params.push(id);
    const result = db
      .prepare(`UPDATE equipment SET ${updates.join(', ')} WHERE id = ?`)
      .run(...params);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Zařízení nenalezeno.' });
    }

    const item = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id);
    res.json({ item });
  });

  app.get('/api/reservations', (req, res) => {
    const { status = 'all' } = req.query;
    const validStatuses = ['all', 'active', 'returned', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Neplatný filtr stavu.' });
    }

    const sql = `
      SELECT id, teacher_name, teacher_email, purpose, borrowed_at, return_at, returned_at, status, created_at
      FROM reservations
      ${status !== 'all' ? 'WHERE status = ?' : ''}
      ORDER BY borrowed_at DESC, id DESC
    `;
    const rows = status !== 'all'
      ? db.prepare(sql).all(status)
      : db.prepare(sql).all();

    const itemsStmt = db.prepare(`
      SELECT e.id, e.code, e.name, e.category
      FROM reservation_items ri
      JOIN equipment e ON e.id = ri.equipment_id
      WHERE ri.reservation_id = ?
      ORDER BY CASE e.category WHEN 'vr' THEN 1 WHEN 'tablet' THEN 2 ELSE 3 END, e.code
    `);

    const reservations = rows.map((r) => ({
      ...r,
      items: itemsStmt.all(r.id)
    }));

    res.json({ reservations });
  });

  app.post('/api/reservations', (req, res) => {
    const {
      teacher_name,
      teacher_email = '',
      purpose = '',
      borrowed_at,
      return_at,
      equipment_ids
    } = req.body || {};

    if (typeof teacher_name !== 'string' || !teacher_name.trim()) {
      return res.status(400).json({ error: 'Jméno učitele je povinné.' });
    }

    if (!Array.isArray(equipment_ids) || equipment_ids.length === 0) {
      return res.status(400).json({ error: 'Vyberte alespoň jeden kus techniky.' });
    }

    const uniqueIds = [...new Set(equipment_ids)];
    if (!uniqueIds.every((id) => Number.isInteger(id) && id > 0)) {
      return res.status(400).json({ error: 'Neplatné ID vybrané techniky.' });
    }

    const start = new Date(borrowed_at);
    const end = new Date(return_at);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      return res.status(400).json({ error: 'Neplatný časový rozsah (vrácení musí být po vypůjčení).' });
    }

    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const placeholders = uniqueIds.map(() => '?').join(',');

    db.exec('BEGIN IMMEDIATE');
    try {
      const selectedEquipment = db
        .prepare(`SELECT id, status FROM equipment WHERE id IN (${placeholders})`)
        .all(...uniqueIds);

      if (selectedEquipment.length !== uniqueIds.length) {
        db.exec('ROLLBACK');
        return res.status(400).json({ error: 'Některá vybraná zařízení neexistují.' });
      }

      const maintenanceItems = selectedEquipment.filter((e) => e.status !== 'active');
      if (maintenanceItems.length > 0) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'Některá vybraná zařízení jsou v servisu.',
          conflicting_ids: maintenanceItems.map((e) => e.id)
        });
      }

      const conflicts = db.prepare(`
        SELECT DISTINCT ri.equipment_id
        FROM reservation_items ri
        JOIN reservations r ON r.id = ri.reservation_id
        WHERE r.status = 'active'
          AND ri.equipment_id IN (${placeholders})
          AND r.borrowed_at < ?
          AND r.return_at > ?
      `).all(...uniqueIds, endIso, startIso);

      if (conflicts.length > 0) {
        db.exec('ROLLBACK');
        return res.status(409).json({
          error: 'Některá vybraná zařízení jsou v tomto termínu již rezervovaná.',
          conflicting_ids: conflicts.map((c) => c.equipment_id)
        });
      }

      const insertRes = db.prepare(`
        INSERT INTO reservations (teacher_name, teacher_email, purpose, borrowed_at, return_at, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'active', ?)
      `).run(
        teacher_name.trim(),
        String(teacher_email || '').trim(),
        String(purpose || '').trim(),
        startIso,
        endIso,
        new Date().toISOString()
      );

      const reservationId = Number(insertRes.lastInsertRowid);
      const insertItem = db.prepare(
        'INSERT INTO reservation_items (reservation_id, equipment_id) VALUES (?, ?)'
      );
      for (const eqId of uniqueIds) {
        insertItem.run(reservationId, eqId);
      }

      db.exec('COMMIT');

      const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(reservationId);
      const items = db.prepare(`
        SELECT e.id, e.code, e.name, e.category
        FROM reservation_items ri
        JOIN equipment e ON e.id = ri.equipment_id
        WHERE ri.reservation_id = ?
        ORDER BY e.code
      `).all(reservationId);

      return res.status(201).json({ reservation: { ...reservation, items } });
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch (_) {}
      return res.status(500).json({ error: 'Chyba při vytváření rezervace.' });
    }
  });

  app.post('/api/reservations/:id/return', (req, res) => {
    const id = Number(req.params.id);
    const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
    if (!reservation) {
      return res.status(404).json({ error: 'Rezervace nenalezena.' });
    }
    if (reservation.status !== 'active') {
      return res.status(400).json({ error: 'Vrátit lze pouze aktivní rezervaci.' });
    }

    db.prepare("UPDATE reservations SET status = 'returned', returned_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);

    const updated = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
    res.json({ reservation: updated });
  });

  app.post('/api/reservations/:id/cancel', (req, res) => {
    const id = Number(req.params.id);
    const reservation = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
    if (!reservation) {
      return res.status(404).json({ error: 'Rezervace nenalezena.' });
    }
    if (reservation.status !== 'active') {
      return res.status(400).json({ error: 'Zrušit lze pouze aktivní rezervaci.' });
    }

    db.prepare("UPDATE reservations SET status = 'cancelled' WHERE id = ?").run(id);

    const updated = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
    res.json({ reservation: updated });
  });

  return app;
}

if (require.main === module) {
  const app = createApp(path.join(__dirname, '..', 'reservations.db'));
  app.listen(PORT, () => {
    console.log(`Server běží na http://localhost:${PORT}`);
  });
}

module.exports = { createApp };
