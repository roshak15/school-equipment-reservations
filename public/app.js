document.addEventListener('DOMContentLoaded', () => {
  const borrowedAtInput = document.getElementById('borrowed-at');
  const returnAtInput = document.getElementById('return-at');
  const summaryBadges = document.getElementById('summary-badges');
  const equipmentPicker = document.getElementById('equipment-picker');
  const selectedCount = document.getElementById('selected-count');
  const reservationForm = document.getElementById('reservation-form');
  const formMessage = document.getElementById('form-message');
  const reservationsList = document.getElementById('reservations-list');
  const statusFilter = document.getElementById('status-filter');
  const searchInput = document.getElementById('search-input');
  const inventoryList = document.getElementById('inventory-list');
  const addEquipmentForm = document.getElementById('add-equipment-form');

  const CATEGORY_LABELS = {
    vr: 'VR Meta Quest 3',
    tablet: 'Google Tablety',
    laptop: 'Notebooky'
  };
  const CATEGORIES = ['vr', 'tablet', 'laptop'];
  const STORAGE_KEY = 'school_equipment_reservations_v1';

  let useLocalFallback = false;
  let currentEquipment = [];
  const selectedEquipment = new Set();

  function createInitialLocalState() {
    const pad = (n) => String(n).padStart(2, '0');
    let id = 1;
    const equipment = [
      ...Array.from({ length: 10 }, (_, i) => ({
        id: id++,
        category: 'vr',
        code: `VR-${pad(i + 1)}`,
        name: `Meta Quest 3 #${pad(i + 1)}`,
        status: 'active'
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        id: id++,
        category: 'tablet',
        code: `TAB-${pad(i + 1)}`,
        name: `Google Tablet #${pad(i + 1)}`,
        status: 'active'
      })),
      ...Array.from({ length: 15 }, (_, i) => ({
        id: id++,
        category: 'laptop',
        code: `NB-${pad(i + 1)}`,
        name: `Notebook #${pad(i + 1)}`,
        status: 'active'
      }))
    ];
    return { nextEqId: id, nextResId: 1, equipment, reservations: [] };
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const initial = createInitialLocalState();
    saveLocalState(initial);
    return initial;
  }

  function saveLocalState(state) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  async function apiRequest(path, options = {}) {
    if (!useLocalFallback) {
      try {
        const res = await fetch(path, options);
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = await res.json();
          return { ok: res.ok, status: res.status, data };
        }
        useLocalFallback = true;
      } catch (_) {
        useLocalFallback = true;
      }
    }
    return handleLocalApi(path, options);
  }

  function handleLocalApi(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const url = new URL(path, window.location.origin);
    const state = loadLocalState();

    if (url.pathname === '/api/equipment' && method === 'GET') {
      const borrowedAt = url.searchParams.get('borrowed_at');
      const returnAt = url.searchParams.get('return_at');
      const now = new Date().toISOString();
      const checkStart = borrowedAt || now;
      const checkEnd = returnAt || now;

      const order = { vr: 1, tablet: 2, laptop: 3 };
      const sorted = [...state.equipment].sort((a, b) =>
        (order[a.category] - order[b.category]) || a.code.localeCompare(b.code)
      );

      const equipment = sorted.map((item) => {
        const conflict = state.reservations.find((r) =>
          r.status === 'active' &&
          r.equipment_ids.includes(item.id) &&
          (borrowedAt && returnAt
            ? r.borrowed_at < checkEnd && r.return_at > checkStart
            : r.borrowed_at <= now && r.return_at > now)
        );
        return {
          ...item,
          is_available: item.status === 'active' && !conflict,
          current_reservation: conflict
            ? { id: conflict.id, teacher_name: conflict.teacher_name, borrowed_at: conflict.borrowed_at, return_at: conflict.return_at }
            : null
        };
      });
      return { ok: true, status: 200, data: { equipment } };
    }

    if (url.pathname === '/api/equipment' && method === 'POST') {
      const { category, code, name } = body;
      if (!['vr', 'tablet', 'laptop'].includes(category) || !code?.trim() || !name?.trim()) {
        return { ok: false, status: 400, data: { error: 'Neplatný vstup: zadejte kategorii, kód a název.' } };
      }
      if (state.equipment.some((e) => e.code === code.trim())) {
        return { ok: false, status: 409, data: { error: 'Zařízení s tímto kódem již existuje.' } };
      }
      const item = { id: state.nextEqId++, category, code: code.trim(), name: name.trim(), status: 'active' };
      state.equipment.push(item);
      saveLocalState(state);
      return { ok: true, status: 201, data: { item } };
    }

    const patchMatch = url.pathname.match(/^\/api\/equipment\/(\d+)$/);
    if (patchMatch && method === 'PATCH') {
      const id = Number(patchMatch[1]);
      const item = state.equipment.find((e) => e.id === id);
      if (!item) return { ok: false, status: 404, data: { error: 'Zařízení nenalezeno.' } };
      if (body.status) item.status = body.status;
      if (body.name) item.name = body.name.trim();
      saveLocalState(state);
      return { ok: true, status: 200, data: { item } };
    }

    if (url.pathname === '/api/reservations' && method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      const filtered = state.reservations
        .filter((r) => status === 'all' || r.status === status)
        .sort((a, b) => b.borrowed_at.localeCompare(a.borrowed_at) || b.id - a.id)
        .map((r) => ({
          ...r,
          items: r.equipment_ids
            .map((id) => state.equipment.find((e) => e.id === id))
            .filter(Boolean)
            .map(({ id, code, name, category }) => ({ id, code, name, category }))
        }));
      return { ok: true, status: 200, data: { reservations: filtered } };
    }

    if (url.pathname === '/api/reservations' && method === 'POST') {
      const { teacher_name, teacher_email = '', purpose = '', borrowed_at, return_at, equipment_ids } = body;
      if (!teacher_name?.trim() || !Array.isArray(equipment_ids) || equipment_ids.length === 0) {
        return { ok: false, status: 400, data: { error: 'Vyplňte jméno učitele a vyberte alespoň jeden kus techniky.' } };
      }
      const start = new Date(borrowed_at);
      const end = new Date(return_at);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
        return { ok: false, status: 400, data: { error: 'Neplatný časový rozsah.' } };
      }
      const startIso = start.toISOString();
      const endIso = end.toISOString();
      const conflictingIds = [];
      for (const id of equipment_ids) {
        const eq = state.equipment.find((e) => e.id === id);
        if (!eq || eq.status !== 'active') conflictingIds.push(id);
        const overlap = state.reservations.some((r) =>
          r.status === 'active' && r.equipment_ids.includes(id) && r.borrowed_at < endIso && r.return_at > startIso
        );
        if (overlap) conflictingIds.push(id);
      }
      if (conflictingIds.length > 0) {
        return {
          ok: false,
          status: 409,
          data: { error: 'Některá vybraná zařízení jsou v tomto termínu již rezervovaná nebo v servisu.', conflicting_ids: [...new Set(conflictingIds)] }
        };
      }
      const reservation = {
        id: state.nextResId++,
        teacher_name: teacher_name.trim(),
        teacher_email: String(teacher_email || '').trim(),
        purpose: String(purpose || '').trim(),
        borrowed_at: startIso,
        return_at: endIso,
        returned_at: null,
        status: 'active',
        created_at: new Date().toISOString(),
        equipment_ids: [...new Set(equipment_ids)]
      };
      state.reservations.push(reservation);
      saveLocalState(state);
      return { ok: true, status: 201, data: { reservation } };
    }

    const actionMatch = url.pathname.match(/^\/api\/reservations\/(\d+)\/(return|cancel)$/);
    if (actionMatch && method === 'POST') {
      const id = Number(actionMatch[1]);
      const action = actionMatch[2];
      const resv = state.reservations.find((r) => r.id === id);
      if (!resv || resv.status !== 'active') {
        return { ok: false, status: 400, data: { error: 'Rezervace není aktivní.' } };
      }
      if (action === 'return') {
        resv.status = 'returned';
        resv.returned_at = new Date().toISOString();
      } else {
        resv.status = 'cancelled';
      }
      saveLocalState(state);
      return { ok: true, status: 200, data: { reservation: resv } };
    }

    return { ok: false, status: 404, data: { error: 'Not found' } };
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function toLocalInputValue(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatCzDateTime(isoStr) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('cs-CZ', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function setDefaultDates() {
    const now = new Date();
    const minutes = Math.ceil(now.getMinutes() / 15) * 15;
    now.setMinutes(minutes, 0, 0);
    const returnDate = new Date(now.getTime() + 2 * 60 * 60 * 1000);
    borrowedAtInput.value = toLocalInputValue(now);
    returnAtInput.value = toLocalInputValue(returnDate);
  }

  function showMessage(text, isError = false) {
    formMessage.textContent = text;
    formMessage.className = `form-message ${isError ? 'msg-error' : 'msg-success'}`;
  }

  async function fetchEquipment() {
    const bVal = borrowedAtInput.value;
    const rVal = returnAtInput.value;
    let url = '/api/equipment';
    if (bVal && rVal) {
      const bIso = new Date(bVal).toISOString();
      const rIso = new Date(rVal).toISOString();
      url += `?borrowed_at=${encodeURIComponent(bIso)}&return_at=${encodeURIComponent(rIso)}`;
    }

    const { data } = await apiRequest(url);
    currentEquipment = data.equipment || [];

    for (const id of [...selectedEquipment]) {
      const item = currentEquipment.find((e) => e.id === id);
      if (!item || !item.is_available) {
        selectedEquipment.delete(id);
      }
    }

    renderSummaryBadges(currentEquipment);
    renderEquipmentPicker(currentEquipment);
    renderInventoryList(currentEquipment);
  }

  function renderSummaryBadges(equipment) {
    summaryBadges.innerHTML = CATEGORIES.map((cat) => {
      const items = equipment.filter((e) => e.category === cat);
      const available = items.filter((e) => e.is_available).length;
      return `<span class="summary-pill">${escapeHtml(CATEGORY_LABELS[cat])}: <strong>${available} / ${items.length}</strong> volných</span>`;
    }).join('');
  }

  function updateSelectedCounter() {
    selectedCount.textContent = `${selectedEquipment.size} vybráno`;
  }

  function renderEquipmentPicker(equipment) {
    equipmentPicker.innerHTML = '';

    for (const category of CATEGORIES) {
      const items = equipment.filter((e) => e.category === category);
      const catDiv = document.createElement('div');
      catDiv.className = 'category-block';

      const header = document.createElement('div');
      header.className = 'category-header';

      const title = document.createElement('h3');
      const availCount = items.filter((e) => e.is_available).length;
      title.textContent = `${CATEGORY_LABELS[category]} (${availCount}/${items.length})`;
      header.appendChild(title);

      const quickDiv = document.createElement('div');
      quickDiv.className = 'quick-select';

      const addBtn = (label, handler) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-sm btn-secondary';
        btn.textContent = label;
        btn.addEventListener('click', handler);
        quickDiv.appendChild(btn);
      };

      addBtn('+1 volný', () => {
        const next = items.find((e) => e.is_available && !selectedEquipment.has(e.id));
        if (next) selectedEquipment.add(next.id);
        renderEquipmentPicker(currentEquipment);
      });

      addBtn('+5 volných', () => {
        const available = items.filter((e) => e.is_available && !selectedEquipment.has(e.id));
        for (const item of available.slice(0, 5)) {
          selectedEquipment.add(item.id);
        }
        renderEquipmentPicker(currentEquipment);
      });

      addBtn('Zrušit výběr', () => {
        for (const item of items) {
          selectedEquipment.delete(item.id);
        }
        renderEquipmentPicker(currentEquipment);
      });

      header.appendChild(quickDiv);
      catDiv.appendChild(header);

      const grid = document.createElement('div');
      grid.className = 'unit-grid';

      for (const item of items) {
        const tile = document.createElement('button');
        tile.type = 'button';
        const isSelected = selectedEquipment.has(item.id);
        tile.className = 'unit-tile';
        if (!item.is_available) tile.classList.add('unavailable');
        if (isSelected) tile.classList.add('selected');
        tile.disabled = !item.is_available;
        tile.textContent = item.code;

        if (item.status === 'maintenance') {
          tile.title = `${item.name} – V servisu`;
        } else if (item.current_reservation) {
          tile.title = `${item.name} – Rezervováno: ${item.current_reservation.teacher_name} (do ${formatCzDateTime(item.current_reservation.return_at)})`;
        } else {
          tile.title = `${item.name} – Volné`;
        }

        tile.addEventListener('click', () => {
          if (!item.is_available) return;
          if (selectedEquipment.has(item.id)) {
            selectedEquipment.delete(item.id);
          } else {
            selectedEquipment.add(item.id);
          }
          renderEquipmentPicker(currentEquipment);
        });

        grid.appendChild(tile);
      }

      catDiv.appendChild(grid);
      equipmentPicker.appendChild(catDiv);
    }

    updateSelectedCounter();
  }

  async function handleReservationSubmit(event) {
    event.preventDefault();
    const teacherName = document.getElementById('teacher-name').value.trim();
    const teacherEmail = document.getElementById('teacher-email').value.trim();
    const purpose = document.getElementById('purpose').value.trim();
    const bVal = borrowedAtInput.value;
    const rVal = returnAtInput.value;
    const equipmentIds = [...selectedEquipment];

    if (!teacherName) {
      showMessage('Vyplňte prosím jméno učitele.', true);
      return;
    }
    if (!bVal || !rVal || new Date(bVal) >= new Date(rVal)) {
      showMessage('Datum vrácení musí být pozdější než datum vypůjčení.', true);
      return;
    }
    if (equipmentIds.length === 0) {
      showMessage('Vyberte prosím alespoň jeden kus techniky.', true);
      return;
    }

    const { ok, data } = await apiRequest('/api/reservations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        teacher_name: teacherName,
        teacher_email: teacherEmail,
        purpose,
        borrowed_at: new Date(bVal).toISOString(),
        return_at: new Date(rVal).toISOString(),
        equipment_ids: equipmentIds
      })
    });

    if (!ok) {
      showMessage(data.error || 'Chyba při vytváření rezervace.', true);
      await fetchEquipment();
      return;
    }

    showMessage('Rezervace byla úspěšně vytvořena.', false);
    selectedEquipment.clear();
    document.getElementById('purpose').value = '';
    await Promise.all([fetchEquipment(), fetchReservations()]);
  }

  async function fetchReservations() {
    const status = statusFilter.value;
    const { data } = await apiRequest(`/api/reservations?status=${encodeURIComponent(status)}`);
    renderReservationsList(data.reservations || []);
  }

  function renderReservationsList(reservations) {
    const search = searchInput.value.trim().toLowerCase();
    const filtered = reservations.filter((r) => {
      if (!search) return true;
      return (
        r.teacher_name.toLowerCase().includes(search) ||
        (r.purpose || '').toLowerCase().includes(search) ||
        r.items.some((item) => item.code.toLowerCase().includes(search))
      );
    });

    if (filtered.length === 0) {
      reservationsList.innerHTML = '<p class="empty-state">Žádné rezervace neodpovídají filtru.</p>';
      return;
    }

    reservationsList.innerHTML = '';
    const now = new Date();

    for (const r of filtered) {
      const isOverdue = r.status === 'active' && new Date(r.return_at) < now;
      const card = document.createElement('div');
      card.className = `reservation-card ${isOverdue ? 'overdue' : ''}`;

      const statusLabels = {
        active: isOverdue ? 'Po termínu' : 'Aktivní',
        returned: 'Vráceno',
        cancelled: 'Zrušeno'
      };
      const badgeClass = isOverdue ? 'badge-overdue' : `badge-${r.status}`;

      const itemsHtml = r.items
        .map((i) => `<span class="item-chip">${escapeHtml(i.code)}</span>`)
        .join('');

      card.innerHTML = `
        <div class="res-top">
          <div>
            <strong>${escapeHtml(r.teacher_name)}</strong>
            ${r.teacher_email ? `<span class="muted">(${escapeHtml(r.teacher_email)})</span>` : ''}
            ${r.purpose ? `<div class="res-purpose">${escapeHtml(r.purpose)}</div>` : ''}
          </div>
          <span class="badge ${badgeClass}">${statusLabels[r.status] || escapeHtml(r.status)}</span>
        </div>
        <div class="res-dates">
          <span>Od: <strong>${escapeHtml(formatCzDateTime(r.borrowed_at))}</strong></span>
          <span>Vrátit do: <strong>${escapeHtml(formatCzDateTime(r.return_at))}</strong></span>
          ${r.returned_at ? `<span>Vráceno: <strong>${escapeHtml(formatCzDateTime(r.returned_at))}</strong></span>` : ''}
        </div>
        <div class="res-items">${itemsHtml}</div>
      `;

      if (r.status === 'active') {
        const actions = document.createElement('div');
        actions.className = 'res-actions';

        const returnBtn = document.createElement('button');
        returnBtn.type = 'button';
        returnBtn.className = 'btn-sm btn-success';
        returnBtn.textContent = 'Vrátit';
        returnBtn.addEventListener('click', async () => {
          const { ok } = await apiRequest(`/api/reservations/${r.id}/return`, { method: 'POST' });
          if (ok) {
            await Promise.all([fetchEquipment(), fetchReservations()]);
          }
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn-sm btn-danger';
        cancelBtn.textContent = 'Zrušit';
        cancelBtn.addEventListener('click', async () => {
          const { ok } = await apiRequest(`/api/reservations/${r.id}/cancel`, { method: 'POST' });
          if (ok) {
            await Promise.all([fetchEquipment(), fetchReservations()]);
          }
        });

        actions.appendChild(returnBtn);
        actions.appendChild(cancelBtn);
        card.appendChild(actions);
      }

      reservationsList.appendChild(card);
    }
  }

  function renderInventoryList(equipment) {
    inventoryList.innerHTML = '';
    for (const item of equipment) {
      const row = document.createElement('div');
      row.className = 'inventory-item';
      row.innerHTML = `
        <span class="inv-code">${escapeHtml(item.code)}</span>
        <span class="inv-name">${escapeHtml(item.name)}</span>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn-sm ${item.status === 'active' ? 'btn-secondary' : 'btn-danger'}`;
      btn.textContent = item.status === 'active' ? 'Aktivní' : 'V servisu';
      btn.addEventListener('click', async () => {
        const nextStatus = item.status === 'active' ? 'maintenance' : 'active';
        const { ok } = await apiRequest(`/api/equipment/${item.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus })
        });
        if (ok) {
          await fetchEquipment();
        }
      });
      row.appendChild(btn);
      inventoryList.appendChild(row);
    }
  }

  async function handleAddEquipmentSubmit(event) {
    event.preventDefault();
    const category = document.getElementById('category').value;
    const code = document.getElementById('code').value.trim();
    const name = document.getElementById('name').value.trim();

    const { ok, data } = await apiRequest('/api/equipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, code, name })
    });
    if (!ok) {
      alert(data.error || 'Chyba při přidávání zařízení.');
      return;
    }
    addEquipmentForm.reset();
    await fetchEquipment();
  }

  borrowedAtInput.addEventListener('change', fetchEquipment);
  returnAtInput.addEventListener('change', fetchEquipment);
  reservationForm.addEventListener('submit', handleReservationSubmit);
  statusFilter.addEventListener('change', fetchReservations);
  searchInput.addEventListener('input', fetchReservations);
  addEquipmentForm.addEventListener('submit', handleAddEquipmentSubmit);

  setDefaultDates();
  fetchEquipment();
  fetchReservations();
});
