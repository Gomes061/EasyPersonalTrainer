import { APP } from './config.js';
import { criarZip, lerZip, crc32 } from './zip.js';

const DB_NAME = 'personal-trainer';

// Migrações: o item N cria a versão N+1 do banco. NUNCA altere itens antigos;
// para novas funcionalidades (treinos, avaliações, financeiro…) apenas ACRESCENTE
// uma migração no final da lista. Os dados já salvos são preservados.
const MIGRATIONS = [
  (db) => {
    db.createObjectStore('alunos', { keyPath: 'id' });
    db.createObjectStore('meta', { keyPath: 'key' });
  },
  // v2 (etapa 2): anamnese, consentimento, avaliações, testes, mídias e arquivos (blobs).
  // Não toca nos dados da etapa 1.
  (db) => {
    for (const nome of ['anamneses', 'consentimentos', 'avaliacoes', 'testes', 'midias', 'arquivos']) {
      db.createObjectStore(nome, { keyPath: 'id' }).createIndex('alunoId', 'alunoId');
    }
  },
  // v3 (etapa 3): periodização. Planejado apenas; a execução (etapa 4) referenciará sessoes/prescricoes por id.
  (db) => {
    for (const nome of ['planejamentos', 'ciclos', 'sessoes', 'prescricoes']) {
      db.createObjectStore(nome, { keyPath: 'id' }).createIndex('alunoId', 'alunoId');
    }
  },
  // v4 (etapa 4): treinos realizados. Ficam separados do planejamento (guardam um retrato do que foi prescrito).
  (db) => {
    for (const nome of ['treinos', 'treinoExercicios', 'series']) {
      db.createObjectStore(nome, { keyPath: 'id' }).createIndex('alunoId', 'alunoId');
    }
  },
  (db) => { db.createObjectStore('financeiro', { keyPath: 'id' }).createIndex('alunoId', 'alunoId'); }, // receitas (com pagamentos) e despesas
  (db) => { db.createObjectStore('agenda', { keyPath: 'id' }).createIndex('alunoId', 'alunoId'); }, // agendamentos de atendimentos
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
  porIndice: (s, idx, chave) => tx(s, 'readonly', (t) => t.objectStore(s).index(idx).getAll(chave)),
  // pares: [[store, valor]] / [[store, chave]] — gravados ou removidos na MESMA transação
  putMany: (pares) => tx([...new Set(pares.map(([s]) => s))], 'readwrite', (t) => { for (const [s, v] of pares) t.objectStore(s).put(v); }),
  removeMany: (pares) => !pares.length ? Promise.resolve() : tx([...new Set(pares.map(([s]) => s))], 'readwrite', (t) => { for (const [s, k] of pares) t.objectStore(s).delete(k); }),
  removePorAluno: (stores, id) => tx(stores, 'readwrite', (t) => {
    for (const s of stores) {
      const os = t.objectStore(s);
      os.index('alunoId').openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
        const c = e.target.result;
        if (c) { os.delete(c.primaryKey); c.continue(); }
      };
    }
  }),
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
// Os arquivos (store "arquivos") vão para o .zip como entradas separadas; no JSON ficam só os metadados.
export async function exportarBackup() {
  const d = await open();
  const nomes = [...d.objectStoreNames];
  const dados = {};
  const arquivos = [];
  await tx(nomes, 'readonly', (t) => {
    for (const s of nomes) {
      const r = t.objectStore(s).getAll();
      r.onsuccess = () => {
        if (s === 'arquivos') {
          dados[s] = r.result.map(({ blob, ...meta }) => { arquivos.push({ id: meta.id, blob }); return meta; });
        } else {
          dados[s] = s === 'meta' ? r.result.filter((m) => !local(m.key)) : r.result;
        }
      };
    }
  });
  return { backup: { app: APP.id, esquema: d.version, exportadoEm: new Date().toISOString(), dados }, arquivos };
}

export async function exportarBackupZip() {
  const { backup, arquivos } = await exportarBackup();
  const json = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  return criarZip([{ nome: 'backup.json', blob: json }, ...arquivos.map((a) => ({ nome: `arquivos/${a.id}`, blob: a.blob }))]);
}

// Aceita .zip (etapa 2) e .json (backups da etapa 1). Confere a integridade antes de qualquer alteração.
export async function lerBackup(arquivo) {
  const cab = new Uint8Array(await arquivo.slice(0, 4).arrayBuffer());
  if (cab[0] === 0x50 && cab[1] === 0x4b) {
    const entradas = await lerZip(arquivo);
    const j = entradas.find((e) => e.nome === 'backup.json');
    if (!j) throw new Error('Este arquivo não é um backup deste aplicativo.');
    if ((await crc32(j.blob)) !== j.crc) throw new Error('Backup corrompido. Nenhum dado foi alterado.');
    let backup;
    try { backup = JSON.parse(await j.blob.text()); } catch { throw new Error('Backup corrompido. Nenhum dado foi alterado.'); }
    const blobs = new Map();
    for (const e of entradas) {
      if (!e.nome.startsWith('arquivos/')) continue;
      if ((await crc32(e.blob)) !== e.crc) throw new Error('Backup corrompido (um arquivo de foto ou vídeo está danificado). Nenhum dado foi alterado.');
      blobs.set(e.nome.slice(9), e.blob);
    }
    return { backup, blobs };
  }
  try { return { backup: JSON.parse(await arquivo.text()), blobs: new Map() }; } catch { throw new Error('Arquivo inválido: não é um backup.'); }
}

// Substitui TODOS os dados pelos do backup, em uma única transação (tudo ou nada).
export async function restaurarBackup(b, blobs = new Map()) {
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
  if ((b.dados.arquivos ?? []).some((r) => !blobs.has(r.id))) {
    throw new Error('Backup incompleto: faltam fotos ou vídeos. Nenhum dado foi alterado.');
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
        rows.forEach((r) => os.put(s === 'arquivos' ? { ...r, blob: blobs.get(r.id) } : r));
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
