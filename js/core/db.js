import { APP } from './config.js';

const DB_NAME = 'personal-trainer';

// Migrações: o item N cria a versão N+1 do banco. NUNCA altere itens antigos;
// para novas funcionalidades (treinos, avaliações, financeiro…) apenas ACRESCENTE
// uma migração no final da lista. Os dados já salvos são preservados.
const MIGRATIONS = [
  (db) => {
    db.createObjectStore('alunos', { keyPath: 'id' });
    db.createObjectStore('meta', { keyPath: 'key' });
  },
];

// Chaves de "meta" iniciadas por "_" são estado local do aparelho e ficam fora do backup.
const local = (k) => String(k).startsWith('_');

let conn;
function open() {
  conn ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, MIGRATIONS.length);
    req.onupgradeneeded = (e) => {
      for (let v = e.oldVersion; v < MIGRATIONS.length; v++) MIGRATIONS[v](req.result, req.transaction);
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); conn = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { conn = null; throw e; });
  return conn;
}

// Executa fn dentro de uma transação e só resolve quando ela foi gravada (oncomplete).
async function tx(stores, mode, fn) {
  const d = await open();
  return new Promise((resolve, reject) => {
    const t = d.transaction(stores, mode);
    let out;
    t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    t.onabort = () => reject(t.error || new Error('Operação cancelada.'));
    try { out = fn(t); } catch (e) { try { t.abort(); } catch { /* já encerrada */ } reject(e); }
  });
}

export const db = {
  getAll: (s) => tx(s, 'readonly', (t) => t.objectStore(s).getAll()),
  get: (s, k) => tx(s, 'readonly', (t) => t.objectStore(s).get(k)),
  count: (s) => tx(s, 'readonly', (t) => t.objectStore(s).count()),
  put: (s, v) => tx(s, 'readwrite', (t) => { t.objectStore(s).put(v); return v; }),
  remove: (s, k) => tx(s, 'readwrite', (t) => { t.objectStore(s).delete(k); }),
};

export const getMeta = async (key, padrao = null) => (await db.get('meta', key))?.value ?? padrao;
export const setMeta = (key, value) => db.put('meta', { key, value });
export const uid = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const versaoDoBanco = async () => (await open()).version;

export async function contarRegistros() {
  const d = await open();
  const nomes = [...d.objectStoreNames].filter((s) => s !== 'meta');
  const out = {};
  await tx(nomes, 'readonly', (t) => {
    for (const s of nomes) {
      const r = t.objectStore(s).count();
      r.onsuccess = () => { out[s] = r.result; };
    }
  });
  return out;
}

/* ---------- Backup ---------- */
export async function exportarBackup() {
  const d = await open();
  const nomes = [...d.objectStoreNames];
  const dados = {};
  await tx(nomes, 'readonly', (t) => {
    for (const s of nomes) {
      const r = t.objectStore(s).getAll();
      r.onsuccess = () => { dados[s] = s === 'meta' ? r.result.filter((m) => !local(m.key)) : r.result; };
    }
  });
  return { app: APP.id, esquema: d.version, exportadoEm: new Date().toISOString(), dados };
}

// Substitui TODOS os dados pelos do backup, em uma única transação (tudo ou nada).
export async function restaurarBackup(b) {
  const d = await open();
  if (!b || b.app !== APP.id || typeof b.dados !== 'object' || b.dados === null) {
    throw new Error('Este arquivo não é um backup deste aplicativo.');
  }
  if (!(b.esquema >= 1) || b.esquema > d.version) {
    throw new Error('Este backup foi criado por uma versão mais nova do aplicativo. Atualize o app e tente de novo.');
  }
  const nomes = [...d.objectStoreNames];
  for (const s of nomes) {
    const rows = b.dados[s] ?? [];
    const chave = s === 'meta' ? 'key' : 'id';
    const ok = Array.isArray(rows) && rows.every((r) => r && typeof r === 'object' && typeof r[chave] === 'string' && r[chave]);
    if (!ok) throw new Error(`Backup corrompido (“${s}”). Nenhum dado foi alterado.`);
  }
  await tx(nomes, 'readwrite', (t) => {
    for (const s of nomes) {
      const os = t.objectStore(s);
      const rows = b.dados[s] ?? [];
      if (s === 'meta') {
        os.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (c) { if (!local(c.key)) c.delete(); c.continue(); }
          else rows.filter((r) => !local(r.key)).forEach((r) => os.put(r));
        };
      } else {
        os.clear();
        rows.forEach((r) => os.put(r));
      }
    }
  });
}

/* ---------- Armazenamento persistente ---------- */
export async function armazenamento() {
  const s = navigator.storage;
  if (!s?.persisted) return { suportado: false };
  const est = await (s.estimate ? s.estimate().catch(() => ({})) : {});
  return { suportado: true, persistente: await s.persisted(), usado: est.usage ?? null, podePedir: !!s.persist };
}

export async function protegerArmazenamento() {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
