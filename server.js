// Gympapa - servidor sin dependencias (solo Node.js)
// Sirve la web de /public y guarda los datos en un archivo JSON.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '3000', 10);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const START_DATE = '2026-12-01'; // el calendario empieza en diciembre de 2026

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
};

// ---------- Base de datos (archivo JSON) ----------
function emptyDb() {
  return { workouts: [], days: [], logs: [] };
}

// Registros antiguos (series + repeticiones + peso) -> lista de series
function migrateLog(l) {
  if (Array.isArray(l.sets)) return l;
  const n = Math.max(1, Math.min(100, parseInt(l.series, 10) || 1));
  const { series, repeticiones, peso, ...rest } = l;
  return { ...rest, sets: Array.from({ length: n }, () => ({ reps: repeticiones, peso: peso ?? null })) };
}

function parseSets(list) {
  if (!Array.isArray(list) || list.length > 100) return null;
  const sets = [];
  for (const x of list) {
    const reps = parseInt(x && x.reps, 10);
    const raw = String((x && x.peso) ?? '').trim().replace(',', '.');
    const peso = raw === '' ? null : Math.round(Number(raw) * 100) / 100;
    if (!(reps >= 1 && reps <= 1000)) return null;
    if (peso !== null && !(Number.isFinite(peso) && peso >= 0 && peso <= 2000)) return null;
    sets.push({ reps, peso });
  }
  return sets;
}

function loadDb() {
  try {
    const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    return {
      workouts: Array.isArray(db.workouts) ? db.workouts : [],
      days: Array.isArray(db.days) ? db.days : [],
      logs: (Array.isArray(db.logs) ? db.logs : []).map(migrateLog),
    };
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('No se pudo leer la base de datos:', e.message);
    return emptyDb();
  }
}

function saveDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE); // escritura atómica
}

let db = loadDb();

// ---------- Utilidades ----------
function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('Demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('JSON no válido'));
      }
    });
    req.on('error', reject);
  });
}

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

function cleanWorkout(w) {
  const nombre = str(w && w.nombre, 100);
  const ejercicios = Array.isArray(w && w.ejercicios) ? w.ejercicios : [];
  const clean = ejercicios
    .map((e) => ({
      ejercicio: str(e.ejercicio, 100),
      series: str(e.series, 20),
      repeticiones: str(e.repeticiones, 20),
      peso: str(e.peso, 20),
      notas: str(e.notas, 300),
    }))
    .filter((e) => e.ejercicio);
  if (!nombre || clean.length === 0) return null;
  return { id: crypto.randomUUID(), nombre, ejercicios: clean, creado: new Date().toISOString() };
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const p = url.pathname;

  if (req.method === 'GET' && p === '/api/data') {
    return send(res, 200, { workouts: db.workouts, days: db.days, logs: db.logs, startDate: START_DATE });
  }

  if (req.method === 'POST' && p === '/api/days/toggle') {
    const { date } = await readBody(req);
    if (!isValidDate(date) || date < START_DATE) return send(res, 400, { error: 'Fecha no válida' });
    const i = db.days.indexOf(date);
    if (i >= 0) db.days.splice(i, 1);
    else db.days.push(date);
    db.days.sort();
    saveDb(db);
    return send(res, 200, { days: db.days });
  }

  if (req.method === 'POST' && p === '/api/days/mark') {
    const { date } = await readBody(req);
    if (!isValidDate(date) || date < START_DATE) return send(res, 400, { error: 'Fecha no válida' });
    if (!db.days.includes(date)) {
      db.days.push(date);
      db.days.sort();
      saveDb(db);
    }
    return send(res, 200, { days: db.days });
  }

  if (req.method === 'POST' && p === '/api/workouts/import') {
    const body = await readBody(req);
    const list = Array.isArray(body.workouts) ? body.workouts : [];
    const added = list.map(cleanWorkout).filter(Boolean);
    if (added.length === 0) return send(res, 400, { error: 'No hay entrenos válidos en el archivo' });
    if (body.replace === true) {
      // si ya existe un entreno con el mismo nombre, se sustituye
      const names = new Set(added.map((w) => w.nombre.toLowerCase()));
      db.workouts = db.workouts.filter((w) => !names.has(w.nombre.toLowerCase()));
    }
    db.workouts.push(...added);
    saveDb(db);
    return send(res, 200, { workouts: db.workouts, added: added.length });
  }

  const del = p.match(/^\/api\/workouts\/([\w-]+)$/);
  if (req.method === 'DELETE' && del) {
    const before = db.workouts.length;
    db.workouts = db.workouts.filter((w) => w.id !== del[1]);
    if (db.workouts.length === before) return send(res, 404, { error: 'No encontrado' });
    saveDb(db);
    return send(res, 200, { workouts: db.workouts });
  }

  // Guarda (o actualiza) lo hecho en un ejercicio: una lista de series con repes y kg.
  // Si se envía un id existente se sustituye; si la lista está vacía, se borra.
  if (req.method === 'POST' && p === '/api/logs') {
    const b = await readBody(req);
    const ejercicio = str(b.ejercicio, 100);
    const sets = parseSets(b.sets);
    if (!ejercicio) return send(res, 400, { error: 'Falta el ejercicio' });
    if (!isValidDate(b.date)) return send(res, 400, { error: 'Fecha no válida' });
    if (!sets) return send(res, 400, { error: 'Revisa las repes y los kg' });

    const i = b.id ? db.logs.findIndex((l) => l.id === b.id) : -1;
    let id = i >= 0 ? db.logs[i].id : null;
    if (sets.length === 0) {
      if (i >= 0) db.logs.splice(i, 1);
      id = null;
    } else if (i >= 0) {
      db.logs[i] = { ...db.logs[i], sets };
    } else {
      id = crypto.randomUUID();
      db.logs.push({ id, ejercicio, entreno: str(b.entreno, 100), date: b.date, sets, creado: new Date().toISOString() });
    }
    // apuntar un ejercicio marca ese día como entrenado
    if (sets.length && b.date >= START_DATE && !db.days.includes(b.date)) {
      db.days.push(b.date);
      db.days.sort();
    }
    saveDb(db);
    return send(res, 200, { id, logs: db.logs, days: db.days });
  }

  const delLog = p.match(/^\/api\/logs\/([\w-]+)$/);
  if (req.method === 'DELETE' && delLog) {
    const before = db.logs.length;
    db.logs = db.logs.filter((l) => l.id !== delLog[1]);
    if (db.logs.length === before) return send(res, 404, { error: 'No encontrado' });
    saveDb(db);
    return send(res, 200, { logs: db.logs });
  }

  if (req.method === 'GET' && p === '/api/health') return send(res, 200, { ok: true });

  return send(res, 404, { error: 'No encontrado' });
}

// ---------- Archivos estáticos ----------
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Prohibido', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) {
      // cualquier ruta desconocida devuelve la app
      return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, html) =>
        e2 ? send(res, 404, 'No encontrado', 'text/plain') : send(res, 200, html, MIME['.html'])
      );
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    console.error(e);
    return send(res, 400, { error: e.message || 'Error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🍑 Gympapa escuchando en http://0.0.0.0:${PORT}`);
  console.log(`   Datos guardados en ${DB_FILE}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
