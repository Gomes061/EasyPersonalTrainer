/* Aba Periodização: planejamentos do aluno, linha do tempo, histórico e comparação.
   Tudo aqui é PLANEJADO. O que o aluno realmente executou será registrado na etapa 4,
   referenciando sessoes/prescricoes por id (nada do planejamento é alterado pela execução). */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, hojeISO, fmtData, fmtDataHora, confirmar, toast } from '../core/ui.js';
import { fmtNum, cheio, enc, acordeao, dado, camposDe, inteiro, erro, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente } from '../core/forms.js';

export const STATUS = { planejado: 'Planejado', andamento: 'Em andamento', concluido: 'Concluído', interrompido: 'Interrompido' };
export const OPC_STATUS = Object.entries(STATUS);
export const rotaP = (alunoId, fim = '') => rotaAluno(alunoId, `/periodizacao${fim}`);
export const hrefP = (alunoId, fim = '') => `#${rotaP(alunoId, fim)}`;
const MAX_COMPARAR = 3;

/* ---------- Datas e status ---------- */
const DIA = 86400000;
const ms = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const somar = (iso, n) => new Date(ms(iso) + n * DIA).toISOString().slice(0, 10);
export const difDias = (a, b) => Math.round((ms(b) - ms(a)) / DIA);
export function duracao(i, f) {
  if (!i || !f || f < i) return '';
  const d = difDias(i, f) + 1;
  return d >= 7 ? `${d} dias · ${fmtNum(Math.round((d / 7) * 10) / 10)} sem.` : `${d} dia${d > 1 ? 's' : ''}`;
}
export const periodo = (c) => [c.inicio && fmtData(c.inicio), c.fim && fmtData(c.fim)].filter(Boolean).join(' → ') || 'Sem datas';
export const atual = (c) => !!(c.inicio && c.fim && c.inicio <= hojeISO() && hojeISO() <= c.fim);
export const vencido = (c) => !!(c.fim && c.fim < hojeISO() && (c.status === 'planejado' || c.status === 'andamento'));
export const badgeSt = (c) => h('span', { class: `badge st-${c.status}` }, STATUS[c.status] ?? c.status);
export const avisoVenc = (c) => vencido(c) && h('span', { class: 'badge venc' }, 'Prazo vencido');
export const ordC = (a, b) => (a.inicio || '9').localeCompare(b.inicio || '9') || (a.ordem ?? 0) - (b.ordem ?? 0);
export const ordN = (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || String(a.nome ?? '').localeCompare(String(b.nome ?? ''));
export const filhos = (ciclos, paiId) => ciclos.filter((c) => (c.paiId ?? null) === paiId).sort(ordC);
export const validarDatas = (v) => (v.inicio && v.fim && v.fim < v.inicio ? ['fim', 'O término não pode ser antes do início.'] : null);

export function subarvore(ciclos, raizId) {
  const out = [ciclos.find((c) => c.id === raizId)].filter(Boolean);
  for (let i = 0; i < out.length; i++) out.push(...ciclos.filter((c) => c.paiId === out[i].id));
  return out;
}

export async function carregar(alunoId, pid) {
  const plano = await db.get('planejamentos', pid);
  if (!plano || plano.alunoId !== alunoId) return null;
  const [c, s, x] = await Promise.all(['ciclos', 'sessoes', 'prescricoes'].map((st) => db.porIndice(st, 'alunoId', alunoId)));
  const f = (l) => l.filter((r) => r.planoId === pid);
  return { plano, ciclos: f(c).sort(ordC), sessoes: f(s).sort(ordN), prescs: f(x).sort(ordN) };
}

// Copia ciclos (com sessões e exercícios) para novos ids; nada do original é alterado.
export function clonar(sub, sessoes, prescs, { planoId, paiId = null, ajustar = (c) => c }) {
  const ids = new Set(sub.map((c) => c.id));
  const mc = new Map(sub.map((c) => [c.id, uid()]));
  const ses = sessoes.filter((s) => ids.has(s.cicloId));
  const msn = new Map(ses.map((s) => [s.id, uid()]));
  const agora = new Date().toISOString();
  const pares = [];
  for (const c of sub) {
    let n = { ...c, id: mc.get(c.id), planoId, paiId: ids.has(c.paiId) ? mc.get(c.paiId) : paiId, status: 'planejado', criadoEm: agora, atualizadoEm: agora };
    if (n.dias) n.dias = Object.fromEntries(Object.entries(n.dias).map(([d, sid]) => [d, msn.get(sid) ?? '']));
    if (!ids.has(c.paiId)) n = ajustar(n);
    pares.push(['ciclos', n]);
  }
  for (const s of ses) pares.push(['sessoes', { ...s, id: msn.get(s.id), planoId, cicloId: mc.get(s.cicloId), criadoEm: agora, atualizadoEm: agora }]);
  for (const x of prescs.filter((p) => msn.has(p.sessaoId))) pares.push(['prescricoes', { ...x, id: uid(), planoId, sessaoId: msn.get(x.sessaoId), criadoEm: agora, atualizadoEm: agora }]);
  return pares;
}

/* ---------- Formulário genérico (reutilizado por ciclos.js) ---------- */
export function paginaForm({ title, voltar, nota, defs, valores, validar, salvar, layout, depois = [] }) {
  const c = camposDe(defs, valores);
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'Salvar');
  const form = h('form', { novalidate: true }, ...(layout ? layout(c.nodo) : defs.map((d) => c.nodo[d.k])), btn);
  form.addEventListener('input', (e) => { if (e.target.id) erro(form, e.target.id, ''); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = c.ler();
    for (const d of defs) erro(form, `f-${d.k}`, '');
    const er = validar?.(v);
    if (er) { erro(form, `f-${er[0]}`, er[1]); c.el[er[0]]?.focus(); return; }
    btn.disabled = true;
    try { if ((await salvar(v)) === 'cancelado') btn.disabled = false; } catch (err) { console.error(err); toast('Não foi possível salvar. Tente novamente.', 'erro'); btn.disabled = false; }
  });
  return {
    c, form,
    pagina: { title, back: voltar, tab: 'alunos', hideTabs: true,
      content: h('div', { class: 'page' }, nota && h('p', { class: 'nota', style: 'margin:0 0 12px' }, nota), form, ...depois),
      actions: [h('button', { class: 'txt-btn', type: 'button', onclick: () => form.requestSubmit() }, 'Salvar')] },
  };
}
export const dupla = (a, b) => h('div', { class: 'dupla' }, a, b);

/* ---------- Lista (aba) ---------- */
async function viewLista({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const todos = (await db.porIndice('planejamentos', 'alunoId', a.id)).sort((x, y) => (y.inicio || '').localeCompare(x.inicio || '') || y.criadoEm.localeCompare(x.criadoEm));
  const ativos = todos.filter((p) => !p.arquivado), arq = todos.filter((p) => p.arquivado);
  let comparando = false;
  const sel = new Set();
  const topo = h('div'), lista = h('div');

  const linha = (p) => {
    const corpo = [h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, p.nome),
      h('div', { class: 'row-sub' }, `${periodo(p)}${p.objetivo ? ` · ${p.objetivo}` : ''}`)), badgeSt(p)];
    if (!comparando) return h('a', { class: 'row', href: hrefP(a.id, `/${enc(p.id)}`) }, ...corpo, h('span', { class: 'chev' }, icon('chevron', 20)));
    return h('button', { class: 'row', type: 'button', 'aria-pressed': String(sel.has(p.id)), onclick: () => {
      if (sel.has(p.id)) sel.delete(p.id); else if (sel.size >= MAX_COMPARAR) { toast(`Compare até ${MAX_COMPARAR} planejamentos.`); return; } else sel.add(p.id);
      desenhar();
    } }, ...corpo, h('span', { class: 'marca' }, icon('check', 14)));
  };
  const desenhar = () => {
    topo.replaceChildren(todos.length >= 2 && h('div', { class: 'barra' },
      h('button', { class: 'btn pequeno', type: 'button', onclick: () => { comparando = !comparando; sel.clear(); desenhar(); } }, comparando ? 'Cancelar' : 'Comparar'),
      comparando && h('button', { class: 'btn pequeno primary', type: 'button', disabled: sel.size < 2, onclick: () => go(rotaP(a.id, `/comparar/${[...sel].map(enc).join(',')}`)) }, `Ver (${sel.size})`)));
    const visiveis = comparando ? todos : ativos;
    lista.replaceChildren(
      visiveis.length ? h('div', { class: 'grupo' }, ...visiveis.map(linha))
        : h('div', { class: 'cartao vazio-card' }, h('p', null, todos.length ? 'Nenhum planejamento ativo.' : 'Nenhum planejamento criado.'), h('a', { class: 'btn primary', href: hrefP(a.id, '/novo') }, 'Novo planejamento')),
      !comparando && arq.length > 0 && acordeao(`Arquivados · ${arq.length}`, null, [h('div', { class: 'grupo', style: 'margin:12px 0 0' }, ...arq.map(linha))]));
  };
  desenhar();
  return {
    title: 'Periodização', back: '/alunos', tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: hrefP(a.id, '/novo'), 'aria-label': 'Novo planejamento' }, icon('plus', 26))],
    content: h('div', { class: 'page' }, ...topoAluno(a, 'periodizacao'), topo, lista),
  };
}

/* ---------- Formulário do planejamento ---------- */
const DEFS = [
  { k: 'nome', rot: 'Nome do planejamento *', tipo: 'texto', max: 100, ph: 'Ex.: Hipertrofia — 1º semestre' },
  { k: 'objetivo', rot: 'Objetivo principal', tipo: 'area' },
  { k: 'objetivosSec', rot: 'Objetivos secundários', tipo: 'area' },
  { k: 'inicio', rot: 'Início', tipo: 'data' }, { k: 'fim', rot: 'Término previsto', tipo: 'data' },
  { k: 'freqSemanal', rot: 'Frequência semanal (dias)', tipo: 'int', ph: 'Ex.: 4' }, { k: 'sessoesSemana', rot: 'Sessões por semana', tipo: 'int', ph: 'Ex.: 4' },
  { k: 'estrategia', rot: 'Estratégia de treinamento', tipo: 'area' },
  { k: 'obs', rot: 'Observações profissionais', tipo: 'area', linhas: 3 },
  { k: 'status', rot: 'Status', tipo: 'sel', opcoes: OPC_STATUS },
];

async function viewForm({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const editando = params.pid != null;
  const base = editando ? await db.get('planejamentos', params.pid) : null;
  if (editando && (!base || base.alunoId !== a.id)) return registroAusente(rotaP(a.id));
  const ana = await db.get('anamneses', a.id);
  const dicaObj = !editando && cheio(ana?.campos?.objetivoPrincipal) ? `Anamnese: ${ana.campos.objetivoPrincipal}` : null;
  const defs = DEFS.map((d) => (d.k === 'objetivo' && dicaObj ? { ...d, dica: dicaObj } : d));
  const { pagina } = paginaForm({
    title: editando ? 'Editar planejamento' : 'Novo planejamento', voltar: editando ? rotaP(a.id, `/${enc(base.id)}`) : rotaP(a.id), nota: a.nome,
    defs, valores: { status: 'planejado', ...base },
    layout: (n) => [n.nome, n.objetivo, n.objetivosSec, dupla(n.inicio, n.fim), dupla(n.freqSemanal, n.sessoesSemana), n.estrategia, n.obs, n.status],
    validar: (v) => (!v.nome ? ['nome', 'Informe o nome do planejamento.'] : validarDatas(v)
      ?? (Number.isNaN(inteiro(v.freqSemanal, 1, 7)) ? ['freqSemanal', 'Use de 1 a 7.'] : null)
      ?? (Number.isNaN(inteiro(v.sessoesSemana, 1, 30)) ? ['sessoesSemana', 'Use de 1 a 30.'] : null)),
    salvar: async (v) => {
      const agora = new Date().toISOString();
      const reg = { ...(base ?? {}), id: base?.id ?? uid(), alunoId: a.id, ...v, freqSemanal: inteiro(v.freqSemanal, 1, 7), sessoesSemana: inteiro(v.sessoesSemana, 1, 30), arquivado: base?.arquivado ?? false, criadoEm: base?.criadoEm ?? agora, atualizadoEm: agora };
      await db.put('planejamentos', reg);
      toast(editando ? 'Planejamento atualizado' : 'Planejamento criado');
      if (editando) back(rotaP(a.id, `/${enc(reg.id)}`)); else replace(rotaP(a.id, `/${enc(reg.id)}`), true);
    },
  });
  return pagina;
}

/* ---------- Visão do planejamento + linha do tempo ---------- */
export const celSemana = (aid, pid, m, rot) => h('a', { class: `cel st-${m.status}${atual(m) ? ' atual' : ''}`, href: hrefP(aid, `/ciclo/${enc(m.id)}`), 'aria-label': `${m.nome}, ${STATUS[m.status]}, ${periodo(m)}` }, rot ?? m.nome.replace(/^semana\s*/i, 'S'));

function trilho(aid, pid, macro, mesos) {
  if (!macro.inicio || !macro.fim || macro.fim < macro.inicio) return null;
  const total = difDias(macro.inicio, macro.fim) + 1;
  const pos = (d) => Math.min(100, Math.max(0, (difDias(macro.inicio, d) / total) * 100));
  const segs = mesos.filter((m) => m.inicio && m.fim && m.fim >= m.inicio).map((m) => {
    const l = pos(m.inicio);
    return h('a', { class: `seg st-${m.status}${atual(m) ? ' atual' : ''}`, style: `left:${l}%;width:${Math.max(3, pos(somar(m.fim, 1)) - l)}%`, href: hrefP(aid, `/ciclo/${enc(m.id)}`), 'aria-label': `${m.nome}, ${periodo(m)}` }, h('span', null, m.nome));
  });
  const hoje = hojeISO();
  return h('div', { class: 'trilho', role: 'group', 'aria-label': 'Linha do tempo do macrociclo' }, ...segs, hoje >= macro.inicio && hoje <= macro.fim && h('i', { class: 'hoje', title: 'Hoje' }));
}

function blocoTempo(aid, pid, ciclos) {
  const macros = filhos(ciclos, null);
  if (!macros.length) return h('div', { class: 'cartao vazio-card' }, h('p', null, 'Nenhum macrociclo ainda. Comece criando o macrociclo (período geral) do planejamento.'));
  return h('div', null, ...macros.map((mc) => {
    const mesos = filhos(ciclos, mc.id);
    return h('div', { class: 'cartao macro' },
      h('a', { class: 'macro-cab', href: hrefP(aid, `/ciclo/${enc(mc.id)}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, mc.nome), h('div', { class: 'row-sub' }, `Macrociclo · ${periodo(mc)}${duracao(mc.inicio, mc.fim) ? ` · ${duracao(mc.inicio, mc.fim)}` : ''}`)), badgeSt(mc), avisoVenc(mc), h('span', { class: 'chev' }, icon('chevron', 20))),
      trilho(aid, pid, mc, mesos),
      ...mesos.map((me) => h('div', { class: 'meso' },
        h('a', { class: 'meso-cab', href: hrefP(aid, `/ciclo/${enc(me.id)}`) }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, me.nome), h('div', { class: 'row-sub' }, `${periodo(me)}${duracao(me.inicio, me.fim) ? ` · ${duracao(me.inicio, me.fim)}` : ''}`)), badgeSt(me), avisoVenc(me)),
        h('div', { class: 'semanas' }, ...filhos(ciclos, me.id).map((mi) => celSemana(aid, pid, mi)), h('a', { class: 'cel st-planejado', href: hrefP(aid, `/${enc(pid)}/novo/micro/${enc(me.id)}`), 'aria-label': 'Adicionar microciclo' }, '+')))),
      h('a', { class: 'btn pequeno', href: hrefP(aid, `/${enc(pid)}/novo/meso/${enc(mc.id)}`) }, icon('plus', 16), 'Mesociclo'));
  }));
}

async function consultaAluno(a) {
  const ana = await db.get('anamneses', a.id);
  const avs = (await db.porIndice('avaliacoes', 'alunoId', a.id)).sort((x, y) => y.data.localeCompare(x.data));
  const c = ana?.campos ?? {};
  const rot = [['Objetivo (anamnese)', c.objetivoPrincipal], ['Disponibilidade semanal', c.disponibilidade], ['Preferências', c.preferencias], ['Lesões anteriores', c.lesoes], ['Dores atuais', c.dores], ['Restrições médicas', c.restricoes], ['Liberação médica', c.liberacao]]
    .filter(([, v]) => cheio(v)).map(([r, v]) => dado(r, h('div', { class: 'txt' }, String(v))));
  const av = avs[0];
  const medidas = av && [av.peso != null && `Peso ${fmtNum(av.peso)} kg`, av.gordura != null && `Gordura ${fmtNum(av.gordura)}%`, av.fcRepouso != null && `FC repouso ${fmtNum(av.fcRepouso)} bpm`].filter(Boolean).join(' · ');
  return acordeao('Dados do aluno (consulta)', 'Anamnese e última avaliação', [
    ...(rot.length ? rot : [h('p', { class: 'nota', style: 'margin:12px 0 0' }, 'Nenhuma informação relevante na anamnese.')]),
    av && dado(`Última avaliação · ${fmtData(av.data)}`, h('div', { class: 'txt' }, medidas || 'Sem medidas principais')),
    h('div', { class: 'barra', style: 'margin-top:12px' }, h('a', { class: 'btn pequeno', href: `#${rotaAluno(a.id, '/anamnese')}` }, 'Anamnese'), h('a', { class: 'btn pequeno', href: `#${rotaAluno(a.id, '/avaliacoes')}` }, 'Avaliações'))]);
}

async function viewPlano({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const d = await carregar(a.id, params.pid);
  if (!d) return registroAusente(rotaP(params.id));
  const { plano: p, ciclos, sessoes, prescs } = d;
  const hoje = (tipo) => ciclos.find((c) => c.tipo === tipo && atual(c) && c.status !== 'interrompido');
  const agora = ['macro', 'meso', 'micro'].map((t) => [t, hoje(t)]);
  const nomeTipo = { macro: 'Macrociclo', meso: 'Mesociclo', micro: 'Microciclo' };
  const micros = ciclos.filter((c) => c.tipo === 'micro');
  const cont = (s) => micros.filter((m) => m.status === s).length;

  const mudarStatus = async (status) => { await db.put('planejamentos', { ...p, status, atualizadoEm: new Date().toISOString() }); replace(rotaP(a.id, `/${enc(p.id)}`)); };
  const duplicar = async () => {
    const ok = await confirmar({ titulo: 'Duplicar planejamento?', mensagem: 'Será criada uma cópia com todos os ciclos, sessões e exercícios, com status “Planejado”. Ajuste as datas depois.', rotulo: 'Duplicar' });
    if (!ok) return;
    const novoId = uid(), agoraIso = new Date().toISOString();
    const raizes = filhos(ciclos, null).flatMap((m) => subarvore(ciclos, m.id));
    const pares = [['planejamentos', { ...p, id: novoId, nome: `${p.nome} (cópia)`, status: 'planejado', arquivado: false, criadoEm: agoraIso, atualizadoEm: agoraIso }], ...clonar(raizes, sessoes, prescs, { planoId: novoId })];
    await db.putMany(pares);
    toast('Planejamento duplicado');
    go(rotaP(a.id, `/${enc(novoId)}`));
  };
  const arquivar = async () => { await db.put('planejamentos', { ...p, arquivado: !p.arquivado, atualizadoEm: new Date().toISOString() }); toast(p.arquivado ? 'Planejamento desarquivado' : 'Planejamento arquivado'); if (!p.arquivado) back(rotaP(a.id)); else replace(rotaP(a.id, `/${enc(p.id)}`)); };
  const excluir = async () => {
    const ok = await confirmar({ titulo: 'Excluir planejamento?', mensagem: `“${p.nome}” será apagado com ${ciclos.length} ciclo(s), ${sessoes.length} sessão(ões) e ${prescs.length} exercício(s) planejados. Não pode ser desfeito.`, rotulo: 'Excluir', perigo: true });
    if (!ok) return;
    await db.removeMany([['planejamentos', p.id], ...ciclos.map((c) => ['ciclos', c.id]), ...sessoes.map((s) => ['sessoes', s.id]), ...prescs.map((x) => ['prescricoes', x.id])]);
    toast('Planejamento excluído'); back(rotaP(a.id));
  };

  const info = [['Objetivo principal', p.objetivo], ['Objetivos secundários', p.objetivosSec], ['Frequência semanal', p.freqSemanal != null && `${p.freqSemanal} dia(s)`], ['Sessões por semana', p.sessoesSemana], ['Estratégia', p.estrategia], ['Observações', p.obs]]
    .filter(([, v]) => cheio(v)).map(([r, v]) => dado(r, h('div', { class: 'txt' }, String(v))));
  const nomeMicro = (s) => { const m = ciclos.find((c) => c.id === s.cicloId); const me = ciclos.find((c) => c.id === m?.paiId); return `${m?.nome ?? '?'}${me ? ` · ${me.nome}` : ''}`; };

  return {
    title: p.nome.length > 22 ? 'Planejamento' : p.nome, back: rotaP(a.id), tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: hrefP(a.id, `/${enc(p.id)}/editar`), 'aria-label': 'Editar planejamento' }, icon('pencil', 22))],
    content: h('div', { class: 'page' },
      h('div', { class: 'aluno-cab' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: 'white-space:normal' }, p.nome), h('div', { class: 'row-sub', style: 'white-space:normal' }, `${a.nome} · ${periodo(p)}${duracao(p.inicio, p.fim) ? ` · ${duracao(p.inicio, p.fim)}` : ''}`)), badgeSt(p), p.arquivado && h('span', { class: 'badge' }, 'Arquivado')),
      h('div', { class: 'cartao' }, h('h3', { class: 'sec', style: 'margin:0 0 6px' }, 'Agora'),
        ...agora.map(([t, c]) => dado(nomeTipo[t], c ? h('a', { href: hrefP(a.id, `/ciclo/${enc(c.id)}`), class: 'txt' }, `${c.nome} (${periodo(c)})`) : h('div', { class: 'txt nada' }, 'Nenhum em andamento hoje'))),
        micros.length > 0 && dado('Semanas', h('div', { class: 'txt' }, `${cont('concluido')} concluída(s) · ${cont('andamento')} em andamento · ${cont('planejado')} planejada(s)${cont('interrompido') ? ` · ${cont('interrompido')} interrompida(s)` : ''}`))),
      info.length > 0 && acordeao('Dados do planejamento', null, info),
      await consultaAluno(a),
      h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, 'Linha do tempo'), h('a', { href: hrefP(a.id, `/${enc(p.id)}/novo/macro/raiz`) }, 'Novo macrociclo')),
      h('div', { class: 'legenda' }, ...Object.entries(STATUS).map(([k, v]) => h('span', { class: `st-${k}` }, h('i'), v)), h('span', null, 'Contorno azul = período atual · Linha vermelha = hoje')),
      blocoTempo(a.id, p.id, ciclos),
      sessoes.length > 0 && acordeao(`Sessões planejadas · ${sessoes.length}`, null, [h('div', { class: 'grupo', style: 'margin:12px 0 0' }, ...sessoes.map((s) => h('a', { class: 'row', href: hrefP(a.id, `/${enc(p.id)}/sessao/${enc(s.id)}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, s.nome), h('div', { class: 'row-sub' }, `${nomeMicro(s)} · ${prescs.filter((x) => x.sessaoId === s.id).length} exercício(s)`)), h('span', { class: 'chev' }, icon('chevron', 20)))))]),
      h('div', { class: 'pilha', style: 'margin-top:16px' },
        p.status === 'planejado' && h('button', { class: 'btn block', type: 'button', onclick: () => mudarStatus('andamento') }, 'Iniciar planejamento'),
        p.status === 'andamento' && h('button', { class: 'btn block', type: 'button', onclick: () => mudarStatus('concluido') }, icon('check', 18), 'Marcar como concluído'),
        p.status === 'andamento' && h('button', { class: 'btn block', type: 'button', onclick: () => mudarStatus('interrompido') }, 'Marcar como interrompido'),
        (p.status === 'concluido' || p.status === 'interrompido') && h('button', { class: 'btn block', type: 'button', onclick: arquivar }, icon('archive', 18), p.arquivado ? 'Desarquivar' : 'Arquivar planejamento'),
        h('button', { class: 'btn block', type: 'button', onclick: duplicar }, icon('copy', 18), 'Duplicar planejamento'),
        h('button', { class: 'btn block perigo', type: 'button', onclick: excluir }, 'Excluir planejamento')),
      h('p', { class: 'rodape' }, `Criado em ${fmtDataHora(p.criadoEm)}`)),
  };
}

/* ---------- Comparar planejamentos ---------- */
async function viewComparar({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const ids = [...new Set(params.ids.split(',').map((s) => { try { return decodeURIComponent(s); } catch { return ''; } }).filter(Boolean))].slice(0, MAX_COMPARAR);
  const ds = (await Promise.all(ids.map((i) => carregar(a.id, i)))).filter(Boolean).sort((x, y) => (x.plano.inicio || '').localeCompare(y.plano.inicio || ''));
  if (ds.length < 2) return registroAusente(rotaP(a.id));
  const n = (l, t) => l.filter((c) => c.tipo === t).length;
  const nomesSessoes = (d) => [...new Set(d.sessoes.map((s) => s.nome))].join('; ') || '—';
  const linhas = [
    ['Status', (d) => STATUS[d.plano.status]], ['Período', (d) => `${periodo(d.plano)}${duracao(d.plano.inicio, d.plano.fim) ? ` (${duracao(d.plano.inicio, d.plano.fim)})` : ''}`],
    ['Objetivo', (d) => d.plano.objetivo], ['Secundários', (d) => d.plano.objetivosSec], ['Frequência', (d) => (d.plano.freqSemanal != null ? `${d.plano.freqSemanal} dia(s)/sem.` : '')],
    ['Sessões/sem.', (d) => d.plano.sessoesSemana], ['Estratégia', (d) => d.plano.estrategia],
    ['Macrociclos', (d) => n(d.ciclos, 'macro')], ['Mesociclos', (d) => n(d.ciclos, 'meso')], ['Microciclos', (d) => n(d.ciclos, 'micro')],
    ['Sessões', (d) => d.sessoes.length], ['Exercícios', (d) => d.prescs.length], ['Nomes das sessões', nomesSessoes],
  ];
  return {
    title: 'Comparar', back: rotaP(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, `${a.nome} · planejamentos lado a lado (valores como cadastrados)`),
      h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela quebra' },
        h('thead', null, h('tr', null, h('th', null, ''), ...ds.map((d) => h('th', null, d.plano.nome)))),
        h('tbody', null, ...linhas.map(([r, f]) => h('tr', null, h('td', null, r), ...ds.map((d) => h('td', null, cheio(f(d)) ? String(f(d)) : '—')))))))),
  };
}

async function cartaoPerfil(a) {
  const ps = await db.porIndice('planejamentos', 'alunoId', a.id);
  const p = ps.find((x) => x.status === 'andamento' && !x.arquivado) ?? ps.filter((x) => !x.arquivado).sort((x, y) => y.criadoEm.localeCompare(x.criadoEm))[0];
  if (!p) return null;
  return h('section', null, h('h3', { class: 'sec' }, 'Periodização'),
    h('div', { class: 'grupo' }, h('a', { class: 'row', href: hrefP(a.id, `/${enc(p.id)}`) }, icon('calendar', 22),
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, p.nome), h('div', { class: 'row-sub' }, `${STATUS[p.status]} · ${periodo(p)}`)), h('span', { class: 'chev' }, icon('chevron', 20)))));
}

export function register() {
  const A = '/alunos/:id/periodizacao';
  route(A, viewLista);
  route(`${A}/novo`, viewForm);
  route(`${A}/comparar/:ids`, viewComparar);
  route(`${A}/:pid`, viewPlano);
  route(`${A}/:pid/editar`, viewForm);
  registry.addProfileTab({ id: 'periodizacao', label: 'Periodização', order: 40, path: (id) => rotaP(id) });
  registry.addProfileSection({ id: 'periodizacao', order: 20, render: cartaoPerfil });
  registry.onAlunoDelete((id) => db.removePorAluno(['planejamentos', 'ciclos', 'sessoes', 'prescricoes'], id));
}
