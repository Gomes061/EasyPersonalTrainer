/* Componentes compartilhados pelos módulos do perfil do aluno (etapa 2 em diante). */
import { registry } from './registry.js';
import { db, getMeta, setMeta } from './db.js';
import { h, icon, iniciais, corAvatar } from './ui.js';

export const enc = encodeURIComponent;
export const rotaAluno = (id, fim = '') => `/alunos/${enc(id)}${fim}`;
export const cheio = (v) => String(v ?? '').trim() !== '';

/* ---------- Números (aceita vírgula) ---------- */
export function numero(v) { // '' → null; inválido → NaN
  const t = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
export const fmtNum = (n) => (n == null || Number.isNaN(n) ? '' : n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
export const emTexto = (n) => (n == null ? '' : String(n).replace('.', ','));
export const fmtTam = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(2)} GB`);

/* ---------- Campos de formulário ---------- */
export function campo(rotulo, el, dica) {
  return h('div', { class: 'campo' }, h('label', { for: el.id }, rotulo), el,
    dica && h('small', { class: 'dica' }, dica), h('small', { class: 'erro', id: `${el.id}-erro`, role: 'alert' }));
}

export function seletor(id, opcoes, valor = '', vazio = '—') {
  const s = h('select', { id }, h('option', { value: '' }, vazio), ...opcoes.map((o) => h('option', { value: o }, o)));
  s.value = valor ?? '';
  return s;
}

export function erro(raiz, id, msg) {
  const el = raiz.querySelector(`#${CSS.escape(id)}`);
  const e = raiz.querySelector(`#${CSS.escape(id)}-erro`);
  if (e) e.textContent = msg ?? '';
  if (el) { if (msg) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
}

export function acordeao(titulo, resumo, corpo, aberto = false) {
  return h('details', { class: 'acordeao', open: aberto },
    h('summary', null,
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, titulo), resumo && h('div', { class: 'resumo-sec' }, resumo)),
      h('span', { class: 'chev' }, icon('chevron', 20))),
    h('div', { class: 'acordeao-corpo' }, ...corpo));
}

export const dado = (rot, val) => h('div', { class: 'dado' }, h('div', { class: 'rot' }, rot), h('div', { class: 'txt' }, val));

/* ---------- Rascunho automático (nunca altera o dado salvo) ---------- */
const chaveR = (k) => `_rascunho:${k}`; // "_" = fica fora do backup
export function rascunho(k) {
  let t;
  return {
    ler: () => getMeta(chaveR(k)),
    gravar: (obj) => { clearTimeout(t); t = setTimeout(() => setMeta(chaveR(k), { em: new Date().toISOString(), obj }).catch(() => {}), 250); },
    limpar: () => { clearTimeout(t); return db.remove('meta', chaveR(k)).catch(() => {}); },
  };
}

export async function limparRascunhosAluno(id) {
  const todos = await db.getAll('meta');
  await Promise.all(todos.filter((m) => m.key.startsWith('_rascunho:') && m.key.includes(`:${id}:`)).map((m) => db.remove('meta', m.key)));
}

/* ---------- Cabeçalho e abas do perfil ---------- */
export function abasPerfil(a, ativa) {
  const nav = h('nav', { class: 'abas', 'aria-label': 'Seções do aluno' },
    ...registry.profileTabs().map((t) => h('a', { href: `#${t.path(a.id)}`, dataset: { replace: '' }, 'aria-current': t.id === ativa ? 'page' : null }, t.label)));
  setTimeout(() => nav.querySelector('[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' }), 60); // mantém a aba atual visível
  return nav;
}

export const topoAluno = (a, ativa) => [
  h('div', { class: 'aluno-cab' },
    h('span', { class: 'avatar', style: `background:${corAvatar(a.id)}`, 'aria-hidden': 'true' }, iniciais(a.nome)),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, a.nome))),
  abasPerfil(a, ativa),
];

const vazioPag = (titulo, msg, voltar, rotulo) => ({
  title: 'Aluno', back: voltar, tab: 'alunos',
  content: h('div', { class: 'page vazio' }, h('p', { class: 'vazio-titulo' }, titulo), h('p', null, msg),
    h('a', { class: 'btn', href: `#${voltar}`, dataset: { replace: '' } }, rotulo)),
});
export const alunoAusente = () => vazioPag('Aluno não encontrado', 'Ele pode ter sido excluído.', '/alunos', 'Ver alunos');
export const registroAusente = (voltar) => vazioPag('Registro não encontrado', 'Ele pode ter sido excluído ou pertencer a outro aluno.', voltar, 'Voltar');

/* ---------- Dados do aluno e arquivos temporários ---------- */
export const buscarAluno = (id) => db.get('alunos', id);

const urls = new Set();
export function urlTemp(blob) { const u = URL.createObjectURL(blob); urls.add(u); return u; }
export function liberarUrls() { urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); }

// Linha de anexo (foto/PDF) que abre em outra aba; o blob é lido do banco ao desenhar.
export function linhaAnexo(anexo, extra) {
  const a = h('a', { class: 'row-main anexo-link', target: '_blank', rel: 'noopener', style: 'color:inherit;text-decoration:none' },
    h('div', { class: 'row-title' }, anexo.nome), h('div', { class: 'row-sub' }, fmtTam(anexo.tamanho)));
  db.get('arquivos', anexo.id).then((r) => { if (r) a.href = urlTemp(r.blob); });
  return h('div', { class: 'row' }, icon(anexo.mime === 'application/pdf' ? 'clipboard' : 'image', 22), a, extra);
}

/* ---------- Construtor de campos por definição (etapa 3) ---------- */
// defs: [{ k, rot, tipo: texto|area|sel|data|num|int, opcoes, vazio, ph, linhas, max, lista, dica }]
export function camposDe(defs, v = {}) {
  const el = {}, nodo = {};
  for (const d of defs) {
    const id = `f-${d.k}`, val = v[d.k] ?? '';
    let e;
    if (d.tipo === 'area') e = h('textarea', { id, rows: d.linhas ?? 2, placeholder: d.ph, value: val });
    else if (d.tipo === 'sel') {
      e = h('select', { id }, d.vazio && h('option', { value: '' }, d.vazio), ...d.opcoes.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o))));
      e.value = val;
    } else if (d.tipo === 'data') e = h('input', { id, type: 'date', value: val });
    else if (d.tipo === 'hora') e = h('input', { id, type: 'time', value: val });
    else e = h('input', { id, type: 'text', placeholder: d.ph, maxlength: d.max, list: d.lista, value: val,
      inputmode: d.tipo === 'int' ? 'numeric' : d.tipo === 'num' ? 'decimal' : null, autocapitalize: d.tipo === 'texto' ? 'sentences' : null });
    el[d.k] = e;
    nodo[d.k] = campo(d.rot, e, d.dica);
  }
  return { el, nodo, ler: () => Object.fromEntries(Object.entries(el).map(([k, e]) => [k, e.value.trim()])) };
}

export function inteiro(v, min, max) { // '' → null; inválido → NaN
  const t = String(v ?? '').trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
}
