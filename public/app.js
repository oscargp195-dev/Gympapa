(() => {
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const START = { y: 2026, m: 11 }; // diciembre 2026 (meses 0-11)

  const state = { workouts: [], days: new Set(), logs: [], session: null };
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
    $('cal-count').textContent = `${count} ${count === 1 ? 'día entrenado' : 'días entrenados'}`;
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
  const fmtNum = (n) => Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 });
  const fmtDate = (d) => { const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1].slice(0, 3)}${+y !== new Date().getFullYear() ? ' ' + y : ''}`; };
  const fmtSet = (s) => `${s.reps}${s.peso !== null && s.peso !== undefined ? ' × ' + fmtNum(s.peso) + ' kg' : ' reps'}`;
  const numOrEmpty = (v) => (/^\d+([.,]\d+)?$/.test(String(v || '').trim()) ? String(v).trim() : '');
  const toInput = (n) => (n === null || n === undefined || n === '' ? '' : String(n).replace('.', ','));

  function logsFor(name, exceptId) {
    const k = exKey(name);
    return state.logs.filter((l) => exKey(l.ejercicio) === k && l.id !== exceptId)
      .sort((a, b) => (b.date + b.creado).localeCompare(a.date + a.creado));
  }

  function renderWorkouts() {
    const list = $('workout-list');
    $('empty').hidden = state.workouts.length > 0;
    const s = loadSession();
    list.innerHTML = state.workouts.map((w) => {
      const resume = s && s.workoutId === w.id && s.date === todayIso();
      return `
      <div class="card workout-card">
        <div class="wc-top">
          <div>
            <h3>${esc(w.nombre)}</h3>
            <span class="meta">${w.ejercicios.length} ejercicio${w.ejercicios.length === 1 ? '' : 's'}</span>
          </div>
          <button class="btn btn-primary btn-small" data-start="${esc(w.id)}">${resume ? 'Continuar' : 'Empezar'}</button>
        </div>
        <p class="wc-ex">${w.ejercicios.map((e) => esc(e.ejercicio)).join(' · ')}</p>
        <div class="workout-foot">
          <button class="link-danger" data-delete="${esc(w.id)}">Eliminar</button>
        </div>
      </div>`;
    }).join('');
  }

  $('workout-list').addEventListener('click', async (e) => {
    const start = e.target.dataset && e.target.dataset.start;
    if (start) return openWorkout(start);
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

  // ---------- Sesión: un ejercicio por pantalla ----------
  // Lo que se va escribiendo se guarda en el móvil (localStorage) para no perderlo,
  // y se envía al servidor al pasar de ejercicio.
  const SKEY = 'gympapa-session';
  function loadSession() {
    try { return JSON.parse(localStorage.getItem(SKEY)); } catch { return null; }
  }
  function persist() { localStorage.setItem(SKEY, JSON.stringify(state.session)); }

  function openWorkout(id) {
    const s = loadSession();
    state.session = s && s.workoutId === id && s.date === todayIso()
      ? s : { workoutId: id, date: todayIso(), index: 0, entries: {} };
    persist();
    location.hash = `#/entreno/${id}`;
  }

  const currentWorkout = () => state.session && state.workouts.find((w) => w.id === state.session.workoutId);

  function getEntry(i) {
    const s = state.session;
    if (!s.entries[i]) {
      const ex = currentWorkout().ejercicios[i];
      const last = logsFor(ex.ejercicio)[0];
      const n = last ? last.sets.length : Math.min(10, parseInt(ex.series, 10) || 1);
      const peso = last ? toInput(last.sets[0].peso) : numOrEmpty(ex.peso);
      s.entries[i] = { logId: null, sets: Array.from({ length: n }, (_, j) => ({
        reps: '', peso: last && last.sets[j] ? toInput(last.sets[j].peso) : peso,
      })) };
    }
    return s.entries[i];
  }

  function renderSession() {
    const view = $('view-session');
    const w = currentWorkout();
    if (!w) { view.innerHTML = '<p class="empty">Cargando…</p>'; return; }
    const s = state.session;
    const i = Math.min(s.index, w.ejercicios.length - 1);
    const ex = w.ejercicios[i];
    const entry = getEntry(i);
    const logs = logsFor(ex.ejercicio, entry.logId);
    const last = logs[0];
    const isLast = i === w.ejercicios.length - 1;
    const planReps = numOrEmpty(ex.repeticiones);

    const plan = [];
    if (ex.series || ex.repeticiones) plan.push(`${esc(ex.series || '?')} × ${esc(ex.repeticiones || '?')}`);
    if (ex.peso) plan.push(esc(ex.peso) + (/^\d+([.,]\d+)?$/.test(ex.peso) ? ' kg' : ''));

    view.innerHTML = `
      <header class="topbar">
        <button class="icon-btn" id="s-back" aria-label="Volver">‹</button>
        <h2 class="s-title">${esc(w.nombre)}</h2>
        <span class="s-count">${i + 1}/${w.ejercicios.length}</span>
      </header>
      <div class="progress"><span style="width:${((i + 1) / w.ejercicios.length) * 100}%"></span></div>

      <h1 class="ex-name">${esc(ex.ejercicio)}</h1>
      ${plan.length ? `<p class="detail">Plan: ${plan.join(' · ')}</p>` : ''}
      ${ex.notas ? `<p class="notes">${esc(ex.notas)}</p>` : ''}
      ${last ? `<p class="last">Última vez (${fmtDate(last.date)}): ${last.sets.map(fmtSet).join(' · ')}</p>` : ''}

      <div class="sets-head"><span>Serie</span><span>Repes</span><span>Kg</span></div>
      <div class="sets" id="sets">
        ${entry.sets.map((st, j) => {
          const prev = last && last.sets[j];
          return `
          <div class="set-row" data-j="${j}">
            <div class="set-bg">Borrar</div>
            <div class="set-inner">
              <span class="set-n">${j + 1}</span>
              <input data-f="reps" inputmode="numeric" pattern="[0-9]*" value="${esc(st.reps)}"
                placeholder="${esc(prev ? prev.reps : planReps || '—')}" aria-label="Repeticiones serie ${j + 1}">
              <input data-f="peso" inputmode="decimal" value="${esc(st.peso)}"
                placeholder="—" aria-label="Kg serie ${j + 1}">
            </div>
          </div>`;
        }).join('')}
      </div>
      <button class="btn btn-ghost btn-wide" id="s-add">+ Añadir serie</button>
      <p class="hint">Desliza una serie a la izquierda para borrarla</p>

      ${logs.length ? `
        <details class="history">
          <summary>Historial (${logs.length})</summary>
          <ul>${logs.map((l) => `<li><span class="h-date">${fmtDate(l.date)}</span><span>${l.sets.map(fmtSet).join(' · ')}</span></li>`).join('')}</ul>
        </details>` : ''}

      <footer class="s-foot">
        <button class="btn btn-ghost" id="s-prev" ${i === 0 ? 'disabled' : ''} aria-label="Ejercicio anterior">‹</button>
        <button class="btn btn-primary" id="s-next">${isLast ? 'Terminar entreno ✓' : 'Siguiente ejercicio ›'}</button>
      </footer>`;
  }

  // Envía al servidor las series del ejercicio i (las que tienen repes)
  async function saveEntry(i) {
    const w = currentWorkout();
    const entry = state.session.entries[i];
    if (!w || !entry) return true;
    const sets = [];
    for (const st of entry.sets) {
      const reps = String(st.reps).trim();
      const peso = String(st.peso).trim().replace(',', '.');
      if (!reps) continue;
      if (!/^\d+$/.test(reps) || +reps < 1) { toast('Repes no válidas'); return false; }
      if (peso && !/^\d+(\.\d{1,2})?$/.test(peso)) { toast(`Kg no válido: ${st.peso} (ej: 62,5)`); return false; }
      sets.push({ reps: +reps, peso: peso === '' ? null : +peso });
    }
    if (!sets.length && !entry.logId) return true;
    try {
      const data = await api('/api/logs', {
        method: 'POST',
        body: { id: entry.logId, ejercicio: w.ejercicios[i].ejercicio, entreno: w.nombre, date: state.session.date, sets },
      });
      entry.logId = data.id;
      state.logs = data.logs;
      state.days = new Set(data.days);
      persist();
      renderCalendar();
      return true;
    } catch (err) {
      toast(err.message);
      return false;
    }
  }

  async function goTo(delta) {
    const s = state.session;
    if (!(await saveEntry(s.index))) return;
    const n = currentWorkout().ejercicios.length;
    if (s.index + delta >= n) {
      localStorage.removeItem(SKEY);
      state.session = null;
      toast('¡Entreno terminado, Papá! 🍑');
      location.hash = '#/';
      return;
    }
    s.index = Math.max(0, s.index + delta);
    persist();
    renderSession();
    window.scrollTo(0, 0);
  }

  const sv = $('view-session');
  sv.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    const j = +e.target.closest('.set-row').dataset.j;
    getEntry(state.session.index).sets[j][f] = e.target.value;
    persist();
  });
  sv.addEventListener('click', async (e) => {
    const id = e.target.id;
    if (id === 's-next') goTo(1);
    else if (id === 's-prev') goTo(-1);
    else if (id === 's-back') {
      if (await saveEntry(state.session.index)) location.hash = '#/entrenos';
    } else if (id === 's-add') {
      const sets = getEntry(state.session.index).sets;
      sets.push({ reps: '', peso: sets.length ? sets[sets.length - 1].peso : '' });
      persist();
      renderSession();
      const rows = sv.querySelectorAll('.set-row');
      rows[rows.length - 1].querySelector('input').focus();
    }
  });

  // Deslizar a la izquierda para borrar una serie
  let swipe = null;
  sv.addEventListener('pointerdown', (e) => {
    const inner = e.target.closest('.set-inner');
    if (!inner || (e.pointerType === 'mouse' && e.button !== 0)) return;
    swipe = { inner, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false };
  });
  sv.addEventListener('pointermove', (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    if (!swipe.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
      if (dx < -10 && Math.abs(dx) > Math.abs(dy)) {
        swipe.active = true;
        swipe.inner.setPointerCapture(e.pointerId);
        swipe.inner.classList.add('dragging');
        document.activeElement && document.activeElement.blur();
      } else return;
    }
    swipe.dx = Math.min(0, dx);
    swipe.inner.style.transform = `translateX(${swipe.dx}px)`;
  });
  function endSwipe(e) {
    if (!swipe || e.pointerId !== swipe.id) return;
    const { inner, dx, active } = swipe;
    swipe = null;
    if (!active) return;
    inner.classList.remove('dragging');
    const row = inner.closest('.set-row');
    if (dx < -inner.offsetWidth * 0.35) {
      inner.style.transform = 'translateX(-110%)';
      row.classList.add('removing');
      setTimeout(() => {
        getEntry(state.session.index).sets.splice(+row.dataset.j, 1);
        persist();
        renderSession();
      }, 200);
    } else {
      inner.style.transform = '';
    }
  }
  sv.addEventListener('pointerup', endSwipe);
  sv.addEventListener('pointercancel', endSwipe);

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
    const h = location.hash;
    const m = h.match(/^#\/entreno\/([\w-]+)$/);
    if (m && (!state.session || state.session.workoutId !== m[1])) {
      const s = loadSession();
      state.session = s && s.workoutId === m[1] && s.date === todayIso()
        ? s : { workoutId: m[1], date: todayIso(), index: 0, entries: {} };
      persist();
    }
    $('view-home').hidden = h !== '' && h !== '#/' && h !== '#';
    $('view-workouts').hidden = h !== '#/entrenos';
    $('view-session').hidden = !m;
    if (h === '#/entrenos') renderWorkouts();
    if (m) renderSession();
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
      if (!$('view-session').hidden) renderSession();
    } catch (e) {
      toast('No se pudo conectar con el servidor');
    }
  }
  init();
})();
