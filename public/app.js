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

  let currentEquipment = [];
  const selectedEquipment = new Set();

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

    const res = await fetch(url);
    const data = await res.json();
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

    const res = await fetch('/api/reservations', {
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

    const data = await res.json();
    if (!res.ok) {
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
    const res = await fetch(`/api/reservations?status=${encodeURIComponent(status)}`);
    const data = await res.json();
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
          const res = await fetch(`/api/reservations/${r.id}/return`, { method: 'POST' });
          if (res.ok) {
            await Promise.all([fetchEquipment(), fetchReservations()]);
          }
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn-sm btn-danger';
        cancelBtn.textContent = 'Zrušit';
        cancelBtn.addEventListener('click', async () => {
          const res = await fetch(`/api/reservations/${r.id}/cancel`, { method: 'POST' });
          if (res.ok) {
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
        const res = await fetch(`/api/equipment/${item.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus })
        });
        if (res.ok) {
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

    const res = await fetch('/api/equipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, code, name })
    });
    const data = await res.json();
    if (!res.ok) {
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
