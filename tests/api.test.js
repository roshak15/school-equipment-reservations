const { createApp } = require('../src/server');
const assert = require('node:assert/strict');
const { describe, it, before, after } = require('node:test');

let app, server, baseUrl;

before(async () => {
  app = createApp(':memory:');
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  app.locals.db.close();
});

describe('API Tests', () => {
  it('GET /api/health returns 200 and { ok: true }', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.deepStrictEqual(data, { ok: true });
  });

  it('GET /api/equipment returns 35 seeded items', async () => {
    const response = await fetch(`${baseUrl}/api/equipment`);
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.strictEqual(data.equipment.length, 35);
    const counts = { vr: 0, tablet: 0, laptop: 0 };
    data.equipment.forEach((item) => {
      counts[item.category]++;
      assert.strictEqual(item.is_available, true);
    });
    assert.strictEqual(counts.vr, 10);
    assert.strictEqual(counts.tablet, 10);
    assert.strictEqual(counts.laptop, 15);
  });

  it('POST /api/reservations creates a reservation and returns 201', async () => {
    const response = await fetch(`${baseUrl}/api/reservations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_name: 'Mgr. Jana Nováková',
        borrowed_at: '2026-10-01T09:00:00Z',
        return_at: '2026-10-01T11:00:00Z',
        equipment_ids: [1, 2, 21]
      })
    });
    assert.strictEqual(response.status, 201);
    const data = await response.json();
    assert.strictEqual(data.reservation.items.length, 3);
  });

  it('POST /api/reservations rejects overlapping reservation with 409', async () => {
    const response = await fetch(`${baseUrl}/api/reservations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_name: 'Mgr. Petr Svoboda',
        borrowed_at: '2026-10-01T09:30:00Z',
        return_at: '2026-10-01T10:30:00Z',
        equipment_ids: [1, 2]
      })
    });
    assert.strictEqual(response.status, 409);
    const data = await response.json();
    assert.ok(Array.isArray(data.conflicting_ids));
    assert.deepStrictEqual(data.conflicting_ids, [1, 2]);
  });

  it('POST /api/reservations allows non-overlapping future reservation with 201', async () => {
    const response = await fetch(`${baseUrl}/api/reservations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_name: 'Mgr. Jana Nováková',
        borrowed_at: '2026-10-02T09:00:00Z',
        return_at: '2026-10-02T11:00:00Z',
        equipment_ids: [1, 2]
      })
    });
    assert.strictEqual(response.status, 201);
  });

  it('POST /api/reservations rejects invalid input with 400', async () => {
    const invalidInputs = [
      { teacher_name: '', borrowed_at: '2026-10-01T09:00:00Z', return_at: '2026-10-01T11:00:00Z', equipment_ids: [1, 2] },
      { teacher_name: 'Mgr. Jana Nováková', borrowed_at: '2026-10-01T09:00:00Z', return_at: '2026-10-01T09:00:00Z', equipment_ids: [1, 2] },
      { teacher_name: 'Mgr. Jana Nováková', borrowed_at: '2026-10-01T09:00:00Z', return_at: '2026-10-01T11:00:00Z', equipment_ids: [] }
    ];

    for (const input of invalidInputs) {
      const response = await fetch(`${baseUrl}/api/reservations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input)
      });
      assert.strictEqual(response.status, 400);
    }
  });

  it('POST /api/reservations/:id/return marks reservation as returned and makes equipment available', async () => {
    const response = await fetch(`${baseUrl}/api/reservations/1/return`, {
      method: 'POST'
    });
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.strictEqual(data.reservation.status, 'returned');
    assert.ok(data.reservation.returned_at);

    const eqRes = await fetch(`${baseUrl}/api/equipment?borrowed_at=2026-10-01T09:00:00Z&return_at=2026-10-01T11:00:00Z`);
    const eqData = await eqRes.json();
    const vr1 = eqData.equipment.find((e) => e.id === 1);
    assert.strictEqual(vr1.is_available, true);
  });

  it('POST /api/reservations/:id/cancel marks reservation as cancelled and frees equipment', async () => {
    const response = await fetch(`${baseUrl}/api/reservations/2/cancel`, {
      method: 'POST'
    });
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.strictEqual(data.reservation.status, 'cancelled');
  });

  it('POST /api/equipment adds a new tablet and returns 201', async () => {
    const response = await fetch(`${baseUrl}/api/equipment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'tablet',
        code: 'TAB-11',
        name: 'Google Tablet #11'
      })
    });
    assert.strictEqual(response.status, 201);
    const data = await response.json();
    assert.strictEqual(data.item.code, 'TAB-11');
  });

  it('POST /api/equipment rejects duplicate code with 409', async () => {
    const response = await fetch(`${baseUrl}/api/equipment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'tablet',
        code: 'TAB-11',
        name: 'Google Tablet #11'
      })
    });
    assert.strictEqual(response.status, 409);
  });

  it('PATCH /api/equipment/:id toggles status to maintenance and returns 200', async () => {
    const response = await fetch(`${baseUrl}/api/equipment/3`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'maintenance' })
    });
    assert.strictEqual(response.status, 200);
    const data = await response.json();
    assert.strictEqual(data.item.status, 'maintenance');
  });

  it('PATCH /api/equipment/:id in maintenance rejects reservation with 409', async () => {
    const response = await fetch(`${baseUrl}/api/reservations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_name: 'Mgr. Jana Nováková',
        borrowed_at: '2026-10-01T09:00:00Z',
        return_at: '2026-10-01T11:00:00Z',
        equipment_ids: [3]
      })
    });
    assert.strictEqual(response.status, 409);
  });
});
