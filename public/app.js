(() => {
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const START = { y: 2026, m: 11 }; // diciembre 2026 (meses 0-11)

  const state = { workouts: [], days: new Set(), logs: [] };
  const $ = (id) => document.getElementById(id);

  // ---------- Utilidades ----------
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const todayIso = () => { const t = new Date(); return iso(t.getFullYear(), t.getMonth(), t.getDate()); };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), 2600);
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Error de conexión');
    return data;
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- Calendario ----------
  const now = new Date();
  let view = { y: now.getFullYear(), m: now.getMonth() };
  if (view.y < START.y || (view.y === START.y && view.m < START.m)) view = { ...START };

  function renderCalendar() {
    const { y, m } = view;
    $('cal-title').textContent = `${MONTHS[m]} ${y}`;
    $('cal-prev').disabled = y === START.y && m === START.m;

    const first = new Date(y, m, 1);
    const offset = (first.getDay() + 6) % 7; // semana empieza en lunes
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const today = todayIso();

    const grid = $('cal-grid');
    grid.innerHTML = '';
    for (let i = 0; i < offset; i++) grid.appendChild(document.createElement('span'));

    let count = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = iso(y, m, d);
      const trained = state.days.has(date);
      if (trained) count++;
      const btn = document.createElement('button');
      btn.className = 'day' + (trained ? ' trained' : '') + (date === today ? ' today' : '');
      btn.dataset.date = date;
      btn.disabled = date > today; // no se pueden marcar días futuros
      btn.innerHTML = `<span class="num">${d}</span>${trained ? '🍑' : ''}`;
      btn.setAttribute('aria-label', `${d} de ${MONTHS[m]}${trained ? ', entrenado' : ''}`);
      grid.appendChild(btn);
    }
    $('cal-count').textContent = count;
    $('cal-total').textContent = state.days.size;
  }

  async function toggleDay(date) {
    try {
      const { days } = await api('/api/days/toggle', { method: 'POST', body: { date } });
      const added = !state.days.has(date);
      state.days = new Set(days);
      renderCalendar();
      const el = document.querySelector(`.day[data-date="${date}"]`);
      if (el && added) el.classList.add('pop');
    } catch (e) {
      toast(e.message);
    }
  }

  $('cal-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.day');
    if (btn && !btn.disabled) toggleDay(btn.dataset.date);
  });
  $('cal-prev').addEventListener('click', () => {
    view.m--; if (view.m < 0) { view.m = 11; view.y--; }
    renderCalendar();
  });
  $('cal-next').addEventListener('click', () => {
    view.m++; if (view.m > 11) { view.m = 0; view.y++; }
    renderCalendar();
  });

  // ---------- Entrenos ----------
  const exKey = (name) => String(name).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const fmtKg = (n) => n === null || n === undefined ? '' :
    Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' kg';
  const fmtDate = (d) => { const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1].slice(0, 3)}${+y !== new Date().getFullYear() ? ' ' + y : ''}`; };
  const fmtLog = (l) => `${l.series} × ${l.repeticiones}${l.peso !== null && l.peso !== undefined ? ' · ' + fmtKg(l.peso) : ''}`;
  const numOrEmpty = (v) => (/^\d+([.,]\d+)?$/.test(String(v || '').trim()) ? String(v).trim() : '');

  function logsFor(name) {
    const k = exKey(name);
    return state.logs.filter((l) => exKey(l.ejercicio) === k)
      .sort((a, b) => (b.date + b.creado).localeCompare(a.date + a.creado));
  }

  function exerciseHtml(w, e) {
    const parts = [];
    if (e.series || e.repeticiones) parts.push(`${esc(e.series || '?')} × ${esc(e.repeticiones || '?')}`);
    if (e.peso) parts.push(esc(e.peso) + (/^\d+([.,]\d+)?$/.test(e.peso) ? ' kg' : ''));
    const logs = logsFor(e.ejercicio);
    const last = logs[0];
    // se rellena con lo último apuntado, o con lo planificado en el CSV
    const vSeries = last ? last.series : numOrEmpty(e.series);
    const vReps = last ? last.repeticiones : numOrEmpty(e.repeticiones);
    const vPeso = last ? (last.peso === null ? '' : String(last.peso).replace('.', ',')) : numOrEmpty(e.peso);
    return `
      <div class="exercise">
        <div class="name">${esc(e.ejercicio)}</div>
        ${parts.length ? `<div class="detail">Plan: ${parts.join(' · ')}</div>` : ''}
        ${e.notas ? `<div class="notes">${esc(e.notas)}</div>` : ''}
        ${last ? `<div class="last">Última vez (${fmtDate(last.date)}): <strong>${fmtLog(last)}</strong></div>` : ''}
        <form class="log-form" data-ex="${esc(e.ejercicio)}" data-w="${esc(w.nombre)}">
          <label>Series<input name="series" inputmode="numeric" pattern="[0-9]*" value="${esc(vSeries)}" required></label>
          <label>Repes<input name="repeticiones" inputmode="numeric" pattern="[0-9]*" value="${esc(vReps)}" required></label>
          <label>Kg<input name="peso" inputmode="decimal" placeholder="—" value="${esc(vPeso)}"></label>
          <button class="btn btn-primary btn-small" type="submit">Apuntar</button>
        </form>
        ${logs.length ? `
          <details class="history">
            <summary>Historial (${logs.length})</summary>
            <ul>${logs.map((l) => `
              <li><span class="h-date">${fmtDate(l.date)}</span><span>${fmtLog(l)}</span>
              <button class="h-del" data-log="${esc(l.id)}" aria-label="Borrar">×</button></li>`).join('')}
            </ul>
          </details>` : ''}
      </div>`;
  }

  function renderWorkouts() {
    const list = $('workout-list');
    // mantener abiertas las tarjetas y los historiales que ya lo estaban
    const openW = new Set([...list.querySelectorAll('.workout[open]')].map((d) => d.dataset.id));
    const openH = new Set([...list.querySelectorAll('.history[open]')].map((d) => d.closest('.exercise').querySelector('form').dataset.ex));
    $('empty').hidden = state.workouts.length > 0;
    list.innerHTML = state.workouts.map((w) => `
      <details class="card workout" data-id="${esc(w.id)}" ${openW.has(w.id) ? 'open' : ''}>
        <summary>
          <div>
            <h3>${esc(w.nombre)}</h3>
            <span class="meta">${w.ejercicios.length} ejercicio${w.ejercicios.length === 1 ? '' : 's'}</span>
          </div>
          <span class="chev">›</span>
        </summary>
        <div class="exercises">
          ${w.ejercicios.map((e) => exerciseHtml(w, e)).join('')}
        </div>
        <div class="workout-foot">
          <button class="link-danger" data-delete="${esc(w.id)}">Eliminar entreno</button>
        </div>
      </details>`).join('');
    list.querySelectorAll('.history').forEach((h) => {
      if (openH.has(h.closest('.exercise').querySelector('form').dataset.ex)) h.open = true;
    });
  }

  $('workout-list').addEventListener('submit', async (e) => {
    const form = e.target.closest('.log-form');
    if (!form) return;
    e.preventDefault();
    const f = new FormData(form);
    const peso = String(f.get('peso') || '').trim().replace(',', '.');
    if (peso && !/^\d+(\.\d{1,2})?$/.test(peso)) return toast('Peso no válido (ej: 62,5)');
    try {
      const data = await api('/api/logs', {
        method: 'POST',
        body: {
          ejercicio: form.dataset.ex, entreno: form.dataset.w, date: todayIso(),
          series: f.get('series'), repeticiones: f.get('repeticiones'), peso,
        },
      });
      state.logs = data.logs;
      state.days = new Set(data.days);
      renderWorkouts();
      renderCalendar();
      toast('Apuntado 💪');
    } catch (err) {
      toast(err.message);
    }
  });

  $('workout-list').addEventListener('click', async (e) => {
    const logId = e.target.dataset && e.target.dataset.log;
    if (logId) {
      if (!confirm('¿Borrar este registro?')) return;
      try {
        const data = await api(`/api/logs/${encodeURIComponent(logId)}`, { method: 'DELETE' });
        state.logs = data.logs;
        renderWorkouts();
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    const id = e.target.dataset && e.target.dataset.delete;
    if (!id) return;
    const w = state.workouts.find((x) => x.id === id);
    if (!confirm(`¿Eliminar "${w ? w.nombre : 'este entreno'}"?`)) return;
    try {
      const data = await api(`/api/workouts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      state.workouts = data.workouts;
      renderWorkouts();
      toast('Entreno eliminado');
    } catch (err) {
      toast(err.message);
    }
  });

  $('mark-today').addEventListener('click', async () => {
    try {
      const { days } = await api('/api/days/mark', { method: 'POST', body: { date: todayIso() } });
      state.days = new Set(days);
      renderCalendar();
      toast('¡Bien hecho, Papá! 🍑');
    } catch (e) {
      toast(e.message);
    }
  });

  // ---------- CSV ----------
  // Admite separador "," o ";" (Excel en español), comillas y BOM.
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/)[0] || '';
    const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
  }

  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const ALIASES = {
    entreno: ['entreno', 'entrenamiento', 'rutina', 'dia', 'workout'],
    ejercicio: ['ejercicio', 'exercise', 'nombre'],
    series: ['series', 'serie', 'sets'],
    repeticiones: ['repeticiones', 'reps', 'repes', 'rep'],
    peso: ['peso', 'kg', 'carga', 'weight'],
    notas: ['notas', 'nota', 'comentarios', 'notes', 'descanso'],
  };

  function csvToWorkouts(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('El CSV está vacío');
    const header = rows[0].map(norm);
    const col = {};
    for (const [key, names] of Object.entries(ALIASES)) {
      col[key] = header.findIndex((h) => names.includes(h));
    }
    if (col.ejercicio < 0) throw new Error('Falta la columna "ejercicio"');

    const map = new Map();
    for (const r of rows.slice(1)) {
      const get = (k) => (col[k] >= 0 ? (r[col[k]] || '').trim() : '');
      const ejercicio = get('ejercicio');
      if (!ejercicio) continue;
      const nombre = get('entreno') || 'Entreno';
      if (!map.has(nombre)) map.set(nombre, { nombre, ejercicios: [] });
      map.get(nombre).ejercicios.push({
        ejercicio, series: get('series'), repeticiones: get('repeticiones'),
        peso: get('peso'), notas: get('notas'),
      });
    }
    return [...map.values()];
  }

  $('csv-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const workouts = csvToWorkouts(await file.text());
      if (!workouts.length) throw new Error('No se encontraron ejercicios en el CSV');
      const existing = new Set(state.workouts.map((w) => w.nombre.toLowerCase()));
      const repeated = workouts.some((w) => existing.has(w.nombre.toLowerCase()));
      const replace = repeated && confirm('Algunos entrenos ya existen con el mismo nombre. ¿Quieres sustituirlos?\n(Cancelar = añadirlos como nuevos)');
      const data = await api('/api/workouts/import', { method: 'POST', body: { workouts, replace } });
      state.workouts = data.workouts;
      renderWorkouts();
      toast(`${data.added} entreno${data.added === 1 ? '' : 's'} importado${data.added === 1 ? '' : 's'}`);
    } catch (err) {
      toast(err.message);
    }
  });

  // ---------- Navegación ----------
  function route() {
    const workouts = location.hash === '#/entrenos';
    $('view-home').hidden = workouts;
    $('view-workouts').hidden = !workouts;
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // ---------- Inicio ----------
  async function init() {
    route();
    renderCalendar();
    renderWorkouts();
    try {
      const data = await api('/api/data');
      state.workouts = data.workouts;
      state.days = new Set(data.days);
      state.logs = data.logs || [];
      renderCalendar();
      renderWorkouts();
    } catch (e) {
      toast('No se pudo conectar con el servidor');
    }
  }
  init();
})();
