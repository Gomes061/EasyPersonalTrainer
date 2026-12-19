/* Histórico cronológico de treinos e detalhe de uma sessão (planejado × executado, correções). */
import { db } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, replace } from '../core/router.js';
import { h, icon, norm, fmtData, fmtDataHora, confirmar, toast } from '../core/ui.js';
import { campo, fmtNum, enc, acordeao, dado, topoAluno, buscarAluno, alunoAusente, registroAusente } from '../core/forms.js';
import { rotaT, hrefT, carregarTudo, comDados, metricas, fmtSerie, hora, ordEx, ordSerie } from './treino.js';

const TIPOS = { planejada: 'Planejada', avulsa: 'Avulsa' };

/* ---------- Histórico ---------- */
async function viewHistorico({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const tudo = await carregarTudo(a.id);
  const ts = tudo.treinos.slice().sort((x, y) => y.data.localeCompare(x.data) || y.inicio.localeCompare(x.inicio));
  const nomesEx = [...new Map(tudo.exs.map((e) => [norm(e.nome), e.nome])).values()].sort((x, y) => x.localeCompare(y));
  const grupos = [...new Set(tudo.exs.map((e) => e.grupo).filter(Boolean))].sort();
  const planos = [...new Map(ts.filter((t) => t.planoId).map((t) => [t.planoId, t.planoNome])).entries()];
  const sel = (id, ops, vazio) => { const s = h('select', { id }, h('option', { value: '' }, vazio), ...ops.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o)))); return s; };
  const de = h('input', { id: 'f-de', type: 'date' }), ate = h('input', { id: 'f-ate', type: 'date' });
  const fEx = sel('f-ex', nomesEx, 'Todos'), fGr = sel('f-gr', grupos, 'Todos'), fTipo = sel('f-tipo', [['planejada', 'Planejada'], ['avulsa', 'Avulsa']], 'Todos'), fPl = sel('f-pl', planos, 'Todas');
  const lista = h('div'), cont = h('p', { class: 'nota' });

  const desenhar = () => {
    const exId = (t) => tudo.exs.filter((e) => e.treinoId === t.id);
    const r = ts.filter((t) => (!de.value || t.data >= de.value) && (!ate.value || t.data <= ate.value) && (!fTipo.value || t.tipo === fTipo.value) && (!fPl.value || t.planoId === fPl.value)
      && (!fEx.value || exId(t).some((e) => norm(e.nome) === norm(fEx.value))) && (!fGr.value || exId(t).some((e) => e.grupo === fGr.value)));
    cont.textContent = `${r.length} de ${ts.length} treino(s)`;
    lista.replaceChildren(r.length ? h('div', { class: 'grupo' }, ...r.map((t) => {
      const es = exId(t), n = tudo.series.filter((s) => s.treinoId === t.id && comDados(s)).length;
      return h('a', { class: 'row', href: hrefT(a.id, `/detalhe/${enc(t.id)}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.nome),
          h('div', { class: 'row-sub' }, `${fmtData(t.data)} · ${TIPOS[t.tipo]}${t.planoNome ? ` · ${t.planoNome}` : ''} · ${es.length} exerc. · ${n} série(s)${t.duracaoMin ? ` · ${t.duracaoMin} min` : ''}`)),
        t.status === 'andamento' ? h('span', { class: 'badge st-andamento' }, 'Em andamento') : h('span', { class: 'chev' }, icon('chevron', 20)));
    })) : h('p', { class: 'nota' }, ts.length ? 'Nenhum treino com esses filtros.' : 'Nenhum treino registrado ainda.'));
  };
  for (const el of [de, ate, fEx, fGr, fTipo, fPl]) el.addEventListener('change', desenhar);
  desenhar();
  return {
    title: 'Histórico', back: `/alunos/${enc(a.id)}/treino`, tab: 'alunos',
    content: h('div', { class: 'page' }, ...topoAluno(a, 'treino'),
      acordeao('Filtros', 'Data, exercício, grupo, tipo, periodização', [campo('De', de), campo('Até', ate), campo('Exercício', fEx), campo('Grupo muscular', fGr), campo('Tipo de sessão', fTipo), campo('Periodização', fPl),
        h('button', { class: 'btn block', type: 'button', onclick: () => { for (const el of [de, ate, fEx, fGr, fTipo, fPl]) el.value = ''; desenhar(); } }, 'Limpar filtros')]),
      cont, lista, h('a', { class: 'btn block', href: hrefT(a.id, '/evolucao') }, icon('activity', 18), 'Ver evolução')),
  };
}

/* ---------- Detalhe ---------- */
async function viewDetalhe({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const t = await db.get('treinos', params.tid);
  if (!t || t.alunoId !== a.id) return registroAusente(rotaT(a.id, '/historico'));
  const tudo = await carregarTudo(a.id);
  const es = tudo.exs.filter((e) => e.treinoId === t.id).sort(ordEx), serDe = (e) => tudo.series.filter((s) => s.exercicioId === e.id).sort(ordSerie);
  const feito = (e) => serDe(e).some(comDados);

  // Planejado × executado (só leitura; a periodização não é alterada)
  const plan = t.planejados ?? [], blocos = [];
  if (t.tipo === 'planejada') {
    const pendentes = [], alterados = [], ok = [];
    for (const p of plan) {
      const e = es.find((x) => x.prescricaoId === p.prescricaoId);
      if (!e || !feito(e)) { pendentes.push(`${p.nome}${p.texto ? ` (${p.texto})` : ''}${e ? ' — sem séries registradas' : ' — removido do treino'}`); continue; }
      const n = serDe(e).filter(comDados).length, difs = [];
      if (norm(e.nome) !== norm(p.nome)) difs.push(`renomeado para “${e.nome}”`);
      if (p.series != null && n !== p.series) difs.push(`${n} série(s) feitas de ${p.series} planejadas`);
      (difs.length ? alterados.push(`${p.nome}: ${difs.join('; ')}`) : ok.push(p.nome));
    }
    const extras = es.filter((e) => !e.prescricaoId && feito(e)).map((e) => e.nome);
    blocos.push(acordeao('Planejado × executado', `${ok.length} conforme · ${alterados.length} alterado(s) · ${pendentes.length} pendente(s) · ${extras.length} adicionado(s)`, [
      ...[['Conforme o planejado', ok], ['Alterados', alterados], ['Pendentes', pendentes], ['Adicionados ao treino', extras]].map(([r, l]) => dado(r, l.length ? h('div', null, ...l.map((x) => h('div', null, `• ${x}`))) : '—')),
      h('p', { class: 'nota' }, 'Somente leitura: a periodização não é alterada automaticamente.')], true));
  }

  const tab = (e) => {
    const ser = serDe(e).filter(comDados), m = metricas(ser);
    return h('div', { class: 'cartao' }, h('div', { class: 'row-title', style: 'white-space:normal' }, e.nome), h('div', { class: 'row-sub' }, [e.grupo, e.planoTexto && `plan.: ${e.planoTexto}`].filter(Boolean).join(' · ') || ' '),
      ser.length ? h('div', { class: 'tabela-wrap', style: 'margin:8px 0' }, h('table', { class: 'tabela centro' }, h('thead', null, h('tr', null, ...['Série', 'Reps', 'Carga', 'RPE'].map((x) => h('th', null, x)))),
        h('tbody', null, ...ser.map((s) => h('tr', null, h('td', null, s.numero), h('td', null, s.reps ?? '—'), h('td', null, s.semCarga ? 'peso corp.' : s.carga != null ? `${fmtNum(s.carga)} kg` : '—'), h('td', null, s.rpe != null ? fmtNum(s.rpe) : '—'))))))
        : h('p', { class: 'nota' }, 'Sem séries registradas.'),
      ser.some((s) => s.obs) && h('div', { class: 'nota' }, ...ser.filter((s) => s.obs).map((s) => h('div', null, `Série ${s.numero}: ${s.obs}`))),
      ser.length > 0 && h('div', { class: 'row-sub' }, [m.volume != null && `Volume: ${fmtNum(m.volume)} kg`, m.rpeMedia != null && `RPE médio: ${fmtNum(m.rpeMedia)}`, m.nPC && `${m.nPC} série(s) de peso corporal (fora do volume)`, m.nSemInfo && `${m.nSemInfo} série(s) sem carga informada (fora do volume)`].filter(Boolean).join(' · ')),
      e.obs && h('div', { class: 'row-sub' }, `Obs. técnicas: ${e.obs}`));
  };
  const todasSer = tudo.series.filter((s) => s.treinoId === t.id && comDados(s)), mt = metricas(todasSer);
  const corr = t.correcoes ?? [];
  const txtCorr = (c) => `${fmtDataHora(c.em)} — ${[c.ex, c.serie != null && `série ${c.serie}`].filter(Boolean).join(', ') || 'sessão'}: ${c.acao ?? `${c.campo}: ${c.de} → ${c.para}`}${c.det ? ` (${c.det})` : ''}`;

  return {
    title: t.nome, back: rotaT(a.id, '/historico'), tab: 'alunos',
    content: h('div', { class: 'page' }, ...topoAluno(a, 'treino'),
      h('div', { class: 'cartao' }, h('div', { class: 'row-title', style: 'white-space:normal' }, t.nome),
        dado('Data', fmtData(t.data)), dado('Horário', `${hora(t.inicio)}${t.fim ? ` → ${hora(t.fim)}` : ''}${t.duracaoMin ? ` (${t.duracaoMin} min)` : ''}`), dado('Tipo', TIPOS[t.tipo]),
        t.planoNome && dado('Periodização', t.planoNome), t.microNome && dado('Microciclo', t.microNome), t.sessaoNome && dado('Sessão planejada', t.sessaoNome),
        dado('Resumo', `${es.filter(feito).length} exercício(s) · ${todasSer.length} série(s)${mt.volume != null ? ` · volume ${fmtNum(mt.volume)} kg` : ''}${mt.rpeMedia != null ? ` · RPE médio ${fmtNum(mt.rpeMedia)}` : ''}`),
        t.obs && dado('Observações gerais', t.obs)),
      t.status === 'andamento' && h('a', { class: 'btn primary block grande', href: hrefT(a.id, `/sessao/${enc(t.id)}`) }, 'Continuar treino'),
      ...blocos,
      h('h3', { class: 'sec' }, 'Exercícios'), ...(es.length ? es.map(tab) : [h('p', { class: 'nota' }, 'Nenhum exercício.')]),
      corr.length > 0 && acordeao('Correções registradas', `${corr.length} alteração(ões) após a finalização`, [h('div', { class: 'nota' }, ...corr.slice().reverse().map((c) => h('div', { style: 'margin-bottom:6px' }, txtCorr(c))))]),
      t.status === 'finalizado' && h('a', { class: 'btn block', href: hrefT(a.id, `/sessao/${enc(t.id)}`) }, icon('pencil', 18), 'Corrigir registros'),
      h('button', { class: 'btn perigo block', type: 'button', onclick: async () => {
        if (!(await confirmar({ titulo: 'Excluir treino?', mensagem: 'O treino, seus exercícios e séries serão apagados definitivamente. Faça um backup antes se precisar do registro.', rotulo: 'Excluir', perigo: true }))) return;
        await db.removeMany([['treinos', t.id], ...es.map((e) => ['treinoExercicios', e.id]), ...tudo.series.filter((s) => s.treinoId === t.id).map((s) => ['series', s.id])]);
        toast('Treino excluído'); replace(rotaT(a.id, '/historico'), true);
      } }, icon('trash', 18), 'Excluir treino')),
  };
}

export function register() {
  route('/alunos/:id/treino/historico', viewHistorico);
  route('/alunos/:id/treino/detalhe/:tid', viewDetalhe);
}
