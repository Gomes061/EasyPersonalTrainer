/* Cartão "Atenção" do Início: agenda de hoje, alunos parados, reavaliações e cobranças atrasadas. */
import { db } from '../core/db.js';
import { registry } from '../core/registry.js';
import { h, icon, hojeISO } from '../core/ui.js';
import { enc, rotaAluno } from '../core/forms.js';
import { addDias } from './agenda.js';
import { receitas, emAtraso, saldo, moeda } from './financeiro.js';

const DIAS_PARADO = 14, DIAS_REAVALIAR = 90;
const dias = (de, ate) => Math.round((Date.parse(`${ate}T12:00:00`) - Date.parse(`${de}T12:00:00`)) / 864e5);

export async function itensAtencao(hoje = hojeISO()) {
  const [alunos, treinos, avs, ags, fin] = await Promise.all(['alunos', 'treinos', 'avaliacoes', 'agenda', 'financeiro'].map((s) => db.getAll(s)));
  const ativos = alunos.filter((a) => a.status === 'ativo'), ultimo = (l, k) => l.reduce((m, x) => (x[k] > m ? x[k] : m), '');
  const parados = [], reaval = [];
  for (const a of ativos) {
    const criado = (a.criadoEm ?? hoje).slice(0, 10), ult = ultimo(treinos.filter((t) => t.alunoId === a.id && t.status === 'finalizado'), 'data');
    if (ult ? dias(ult, hoje) >= DIAS_PARADO : dias(criado, hoje) >= DIAS_PARADO) parados.push({ a, txt: ult ? `há ${dias(ult, hoje)} dias sem treino registrado` : 'sem treino registrado', rota: rotaAluno(a.id, '/treino') });
    const ua = ultimo(avs.filter((v) => v.alunoId === a.id), 'data');
    if (ua ? dias(ua, hoje) >= DIAS_REAVALIAR : dias(criado, hoje) >= 30) reaval.push({ a, txt: ua ? `última avaliação há ${dias(ua, hoje)} dias` : 'nunca avaliado(a)', rota: rotaAluno(a.id, '/avaliacoes') });
  }
  const hojeAg = ags.filter((x) => x.data === hoje && x.status !== 'cancelado').sort((x, y) => x.hora.localeCompare(y.hora));
  return { parados, reaval, hojeAg, semConfirmar: ags.filter((x) => x.status === 'agendado' && x.data < hoje && x.data >= addDias(hoje, -30)).length, atrasadas: receitas(fin).filter((r) => emAtraso(r, hoje)) };
}

async function widget() {
  const r = await itensAtencao();
  const nomeProx = r.hojeAg.find((x) => x.status === 'agendado');
  const linhas = [
    r.hojeAg.length > 0 && h('a', { class: 'row', href: '#/agenda' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `Hoje: ${r.hojeAg.length} atendimento(s)`), h('div', { class: 'row-sub' }, nomeProx ? `Próximo às ${nomeProx.hora}` : 'Todos já registrados'))),
    r.semConfirmar > 0 && h('a', { class: 'row', href: '#/agenda' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${r.semConfirmar} atendimento(s) sem confirmação`), h('div', { class: 'row-sub' }, 'Marque presente ou falta na agenda'))),
    r.atrasadas.length > 0 && h('a', { class: 'row', href: '#/financeiro' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: 'color:var(--danger)' }, `${r.atrasadas.length} cobrança(s) atrasada(s)`), h('div', { class: 'row-sub' }, moeda(r.atrasadas.reduce((t, x) => t + saldo(x), 0))))),
    ...r.parados.slice(0, 4).map((p) => h('a', { class: 'row', href: `#${p.rota}` }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, p.a.nome), h('div', { class: 'row-sub' }, p.txt)))),
    ...r.reaval.slice(0, 4).map((p) => h('a', { class: 'row', href: `#${p.rota}` }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `Reavaliar: ${p.a.nome}`), h('div', { class: 'row-sub' }, p.txt)))),
  ].filter(Boolean);
  if (!linhas.length) return null;
  const extra = Math.max(0, r.parados.length - 4) + Math.max(0, r.reaval.length - 4);
  return h('section', { class: 'cartao' }, h('p', { class: 'vazio-titulo', style: 'font-size:17px;text-align:left;margin:0 0 4px' }, 'Atenção'), h('div', { class: 'grupo' }, ...linhas), extra > 0 && h('p', { class: 'nota', style: 'margin:6px 0 0' }, `+ ${extra} outro(s) alerta(s) nas fichas dos alunos.`));
}

// Atalhos de uso diário no topo do Início
async function atalhos() {
  const it = [['plus', 'Novo aluno', '#/alunos/novo', 'c1'], ['calendar', 'Agendar', '#/agenda/novo', 'c2'], ['dollar', 'Receita', '#/financeiro/receita/nova', 'c3'], ['clipboard', 'Despesa', '#/financeiro/despesa/nova', 'c4'],
    ['users', 'Alunos', '#/alunos', 'c5'], ['clock', 'Agenda', '#/agenda', 'c2'], ['file', 'Relatórios', '#/relatorios', 'c6'], ['settings', 'Ajustes', '#/ajustes', 'c7']];
  return h('nav', { class: 'atalhos', 'aria-label': 'Atalhos' }, ...it.map(([ic, rot, href, c]) => h('a', { class: `atalho ${c}`, href }, h('span', { class: 'ic' }, icon(ic, 22)), rot)));
}

export function register() {
  registry.addDashboardWidget({ id: 'atalhos', order: 1, render: atalhos });
  registry.addDashboardWidget({ id: 'atencao', order: 8, render: widget });
}
