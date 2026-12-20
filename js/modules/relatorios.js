/* Relatórios individuais e gerais. Tudo é calculado no aparelho; "Exportar PDF" usa a impressão do sistema
   (no iPhone: Compartilhar → Salvar em Arquivos / Imprimir → PDF). Nenhum dado sai do aparelho. */
import { db, getMeta } from '../core/db.js';
import { route } from '../core/router.js';
import { h, icon, norm, hojeISO, fmtData, fmtDataHora, idade } from '../core/ui.js';
import { campo, fmtNum, enc, rotaAluno } from '../core/forms.js';
import { carregarTudo, metricas, comDados } from './treino.js';
import { grafico } from './evolucao.js';
import { moeda, r2, liquido, pago, saldo, statusDe, STATUS_FIN, SERVICOS, FORMAS, antecipado, receitas, despesas, resumo, addMes, mesDe, nomeMes, mesCurto } from './financeiro.js';

const TIPOS = [['evolucao', 'Evolução do aluno (completo)'], ['avaliacoes', 'Histórico de avaliações'], ['treinos', 'Evolução dos treinamentos'], ['frequencia', 'Frequência de atendimentos'], ['fin-aluno', 'Financeiro individual'], ['geral', 'Geral de receitas e despesas']];
const soma = (l) => r2(l.reduce((t, x) => t + x, 0));
const tabela = (cabs, linhas, rodape) => h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela centro' }, h('thead', null, h('tr', null, ...cabs.map((c) => h('th', null, c)))),
  h('tbody', null, ...linhas.map((l) => h('tr', null, ...l.map((c) => h('td', null, c ?? '—'))))), rodape && h('tfoot', null, h('tr', null, ...rodape.map((c) => h('td', { style: 'font-weight:700' }, c))))));
const vazio = (t) => h('p', { class: 'nota', style: 'margin:0 0 10px' }, t);
const dentro = (d, de, ate) => (!de || d >= de) && (!ate || d <= ate);
const delta = (a, b, un = '') => `${fmtNum(a)} → ${fmtNum(b)}${un} (${b - a > 0 ? '+' : b - a < 0 ? '−' : ''}${fmtNum(Math.abs(r2(b - a)))}${un})`;
const mesesEntre = (de, ate) => { const l = []; for (let m = mesDe(de), fim = mesDe(ate); m <= fim && l.length < 36; m = addMes(m, 1)) l.push(m); return l; };

/* ---------- Seções ---------- */
async function secAvaliacoes(a, de, ate) {
  const avs = (await db.porIndice('avaliacoes', 'alunoId', a.id)).filter((v) => dentro(v.data, de, ate)).sort((x, y) => x.data.localeCompare(y.data));
  const out = [h('h3', null, 'Histórico de avaliações físicas')];
  if (!avs.length) return [...out, vazio('Nenhuma avaliação no período.')];
  const u = (v) => (v.massaMuscular != null ? `${fmtNum(v.massaMuscular)} ${v.massaUnid ?? ''}` : null);
  out.push(tabela(['Data', 'Peso (kg)', 'Estatura (cm)', 'Gordura (%)', 'Massa musc.'], avs.map((v) => [fmtData(v.data), v.peso != null ? fmtNum(v.peso) : null, v.estatura != null ? fmtNum(v.estatura) : null, v.gordura != null ? fmtNum(v.gordura) : null, u(v)])));
  if (avs.length >= 2) {
    const linhas = [['Peso', 'peso', ' kg'], ['Gordura', 'gordura', '%'], ['Estatura', 'estatura', ' cm']].map(([r, k, un]) => { const c = avs.filter((v) => v[k] != null); return c.length >= 2 ? `${r}: ${delta(c[0][k], c.at(-1)[k], un)}` : null; }).filter(Boolean);
    if (linhas.length) out.push(h('p', { class: 'meta-rel' }, `Variação da primeira (${fmtData(avs[0].data)}) à última avaliação (${fmtData(avs.at(-1).data)}) — apenas numérica: ${linhas.join(' · ')}`));
  } else out.push(vazio('Apenas 1 avaliação no período: não há variação a mostrar.'));
  return out;
}

async function secTreinos(a, de, ate) {
  const tudo = await carregarTudo(a.id), ts = tudo.treinos.filter((t) => t.status === 'finalizado' && dentro(t.data, de, ate)).sort((x, y) => x.data.localeCompare(y.data) || x.inicio.localeCompare(y.inicio));
  const out = [h('h3', null, 'Evolução dos treinamentos')];
  if (!ts.length) return [...out, vazio('Nenhum treino finalizado no período.')];
  const ids = new Set(ts.map((t) => t.id)), ser = tudo.series.filter((s) => ids.has(s.treinoId) && comDados(s)), mt = metricas(ser), durs = ts.map((t) => t.duracaoMin).filter(Boolean);
  out.push(h('p', { class: 'meta-rel' }, [`${ts.length} sessão(ões) finalizada(s)`, `${ser.length} série(s)`, mt.volume != null && `volume total ${fmtNum(mt.volume)} kg (só séries com carga externa)`, durs.length && `duração média ${Math.round(durs.reduce((x, y) => x + y, 0) / durs.length)} min`, mt.rpeMedia != null && `RPE médio ${fmtNum(mt.rpeMedia)}`].filter(Boolean).join(' · ')));
  const porEx = new Map();
  for (const t of ts) for (const e of tudo.exs.filter((x) => x.treinoId === t.id)) { // sessões em ordem cronológica; exercícios agrupados pelo nome, nunca misturados
    const s = tudo.series.filter((x) => x.exercicioId === e.id && comDados(x)); if (!s.length) continue;
    const k = norm(e.nome), reg = porEx.get(k) ?? { nome: e.nome, ss: [] }; reg.ss.push({ t, s }); porEx.set(k, reg);
  }
  const linhas = [...porEx.values()].sort((x, y) => x.nome.localeCompare(y.nome)).map((r) => {
    const M = r.ss.map((x) => metricas(x.s)), p = M[0], u = M.at(-1), todas = metricas(r.ss.flatMap((x) => x.s));
    const par = (k, un = '') => (r.ss.length >= 2 && p[k] != null && u[k] != null ? delta(p[k], u[k], un) : p[k] != null && r.ss.length === 1 ? `${fmtNum(p[k])}${un} (1 sessão)` : null);
    return [r.nome, r.ss.length, par('cargaMax', ' kg'), par('volume', ' kg'), todas.rpeMedia != null ? fmtNum(todas.rpeMedia) : null];
  });
  out.push(tabela(['Exercício', 'Sessões', 'Carga máx. (1ª → última)', 'Volume (1ª → última)', 'RPE médio'], linhas));
  out.push(vazio('Comparações apenas numéricas, por exercício e sessões finalizadas. Série de peso corporal ou sem carga informada não entra na carga/volume. Carga maior não significa, por si só, melhora geral.'));
  return out;
}

async function secFrequencia(a, de, ate) {
  const [tudo, planos] = await Promise.all([carregarTudo(a.id), db.porIndice('planejamentos', 'alunoId', a.id)]);
  const ts = tudo.treinos.filter((t) => t.status === 'finalizado' && dentro(t.data, de, ate)).sort((x, y) => x.data.localeCompare(y.data));
  const out = [h('h3', null, 'Frequência de atendimentos')];
  if (!ts.length) return [...out, vazio('Nenhum atendimento (treino finalizado) no período.')];
  const ini = de || ts[0].data, fim = ate || hojeISO(), semanas = Math.max(1, (Date.parse(fim) - Date.parse(ini)) / 6048e5), meses = mesesEntre(ini, fim);
  const cont = meses.map((m) => ts.filter((t) => mesDe(t.data) === m).length);
  let maior = 0; for (let i = 1; i < ts.length; i++) maior = Math.max(maior, Math.round((Date.parse(ts[i].data) - Date.parse(ts[i - 1].data)) / 864e5));
  const plano = planos.find((p) => p.status === 'andamento' && p.freqSemanal);
  out.push(h('p', { class: 'meta-rel' }, [`${ts.length} atendimento(s)`, `média de ${fmtNum(r2(ts.length / semanas))} por semana`, `último em ${fmtData(ts.at(-1).data)}`, ts.length > 1 && `maior intervalo entre atendimentos: ${maior} dia(s)`, plano && `planejado em “${plano.nome}”: ${plano.freqSemanal}×/semana`].filter(Boolean).join(' · ')));
  out.push(tabela(['Mês', 'Atendimentos'], meses.map((m, i) => [nomeMes(m), cont[i]]), ['Total', ts.length]));
  if (meses.length >= 2) out.push(grafico(meses.map(mesCurto), [{ cls: '1', vals: cont }], 'barra', 'Atendimentos por mês'));
  return out;
}

async function secFinAluno(a, de, ate) {
  const lan = (await db.porIndice('financeiro', 'alunoId', a.id)).filter((l) => l.tipo === 'receita' && dentro(l.vencimento, de, ate)).sort((x, y) => x.vencimento.localeCompare(y.vencimento));
  const out = [h('h3', null, 'Financeiro do aluno')];
  if (!lan.length) return [...out, vazio('Nenhuma cobrança no período.')];
  out.push(tabela(['Vencimento', 'Descrição', 'Líquido', 'Recebido', 'Em aberto', 'Situação'], lan.map((r) => [fmtData(r.vencimento), r.descricao, moeda(liquido(r)), moeda(pago(r)), moeda(saldo(r)), `${STATUS_FIN[statusDe(r)]}${antecipado(r) ? ' (antec.)' : ''}`]), ['', 'Total', moeda(soma(lan.map(liquido))), moeda(soma(lan.map(pago))), moeda(soma(lan.map(saldo))), '']));
  const ps = lan.flatMap((r) => r.pagamentos ?? []), porForma = Object.entries(FORMAS).map(([k, n]) => [n, soma(ps.filter((p) => p.forma === k).map((p) => p.valor))]).filter(([, v]) => v > 0);
  out.push(h('p', { class: 'meta-rel' }, [`Descontos concedidos: ${moeda(soma(lan.map((r) => r.desconto ?? 0)))}`, porForma.length && `Recebido por forma: ${porForma.map(([n, v]) => `${n} ${moeda(v)}`).join(', ')}`, `Atrasado hoje: ${moeda(soma(lan.filter((r) => saldo(r) > 0 && r.vencimento < hojeISO()).map(saldo)))}`].filter(Boolean).join(' · ')));
  return out;
}

async function secGeral(alunos, alunoId, de, ate) {
  let lan = await db.getAll('financeiro');
  const filtroAluno = alunoId && alunoId !== 'todos', nomes = new Map(alunos.map((x) => [x.id, x.nome]));
  if (filtroAluno) lan = lan.filter((l) => l.tipo === 'receita' && l.alunoId === alunoId);
  const out = [h('h3', null, filtroAluno ? 'Receitas do aluno' : 'Receitas e despesas')], R = resumo(lan, de, ate);
  if (!R.rs.length && !R.ps.length && !R.ds.length) return [...out, vazio('Nenhum lançamento no período.')];
  out.push(tabela(['Faturado', 'Recebido', 'Pendente', 'Despesas', 'Lucro estimado'], [[moeda(R.faturado), moeda(R.recebido), moeda(R.pendente), moeda(R.despesas), moeda(R.lucro)]]));
  out.push(h('p', { class: 'meta-rel' }, `Faturado = cobranças com vencimento no período (líquido de descontos). Recebido = pagamentos efetivamente realizados no período. Lucro estimado = recebido − despesas${filtroAluno ? ' (despesas não são vinculadas a alunos e ficam fora deste filtro)' : ''}.`));
  const datas = [...R.rs.map((r) => r.vencimento), ...R.ps.map((p) => p.data), ...R.ds.map((d) => d.data)].sort(), ini = de || datas[0], fim = ate || datas.at(-1), meses = mesesEntre(ini, fim), porMes = meses.map((m) => resumo(lan, `${m}-01`, `${m}-31`));
  const lim = (m) => ({ a: de && m === mesDe(de) ? de : `${m}-01`, b: ate && m === mesDe(ate) ? ate : `${m}-31` });
  const pm = meses.map((m) => { const { a, b } = lim(m); return resumo(lan, a, b); });
  out.push(h('h3', null, 'Mês a mês'), tabela(['Mês', 'Faturado', 'Recebido', 'Despesas', 'Lucro'], meses.map((m, i) => [nomeMes(m), moeda(pm[i].faturado), moeda(pm[i].recebido), moeda(pm[i].despesas), moeda(pm[i].lucro)])));
  if (meses.length >= 2) out.push(grafico(meses.map(mesCurto), [{ cls: '1', vals: pm.map((x) => x.recebido) }], 'barra', 'Recebido por mês'));
  out.push(h('h3', null, 'Por tipo de atendimento'), tabela(['Atendimento', 'Faturado', 'Recebido'], Object.entries(SERVICOS).map(([k, n]) => [n, moeda(R[k].fat), moeda(R[k].rec)])));
  if (!filtroAluno && R.ds.length) { const cats = [...new Set(R.ds.map((d) => d.categoria))]; out.push(h('h3', null, 'Despesas por categoria'), tabela(['Categoria', 'Total'], cats.map((c) => [c, moeda(soma(R.ds.filter((d) => d.categoria === c).map((d) => d.valor)))]).sort((x, y) => 0), ['Total', moeda(R.despesas)])); }
  if (!filtroAluno) {
    const ids = [...new Set(R.rs.map((r) => r.alunoId).concat(R.ps.map((p) => p.r.alunoId)))];
    const linhas = ids.map((id) => [nomes.get(id) ?? 'Aluno removido', moeda(soma(R.rs.filter((r) => r.alunoId === id).map(liquido))), moeda(soma(R.ps.filter((p) => p.r.alunoId === id).map((p) => p.valor))), moeda(soma(R.rs.filter((r) => r.alunoId === id).map(saldo)))]);
    if (linhas.length) out.push(h('h3', null, 'Receitas por aluno'), tabela(['Aluno', 'Faturado', 'Recebido', 'Pendente'], linhas));
  }
  return out;
}

/* ---------- Tela ---------- */
async function view({ params }) {
  const prof = (await getMeta('profissional')) ?? {};
  const alunos = (await db.getAll('alunos')).sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR', { sensitivity: 'base' }));
  const selTipo = h('select', { id: 'r-tipo' }, ...TIPOS.map(([v, r]) => h('option', { value: v }, r)));
  const selAluno = h('select', { id: 'r-aluno' }, h('option', { value: 'todos' }, 'Todos os alunos'), ...alunos.map((a) => h('option', { value: a.id }, a.nome)));
  if (params.alunoId && alunos.some((a) => a.id === params.alunoId)) { selAluno.value = params.alunoId; } else selTipo.value = 'geral';
  const de = h('input', { id: 'r-de', type: 'date' }), ate = h('input', { id: 'r-ate', type: 'date' });
  const preset = h('select', { id: 'r-preset' }, ...[['tudo', 'Todo o período'], ['mes', 'Mês atual'], ['90', 'Últimos 90 dias'], ['ano', 'Ano atual'], ['custom', 'Personalizado']].map(([v, r]) => h('option', { value: v }, r)));
  const doc = h('div', { class: 'rel-doc', id: 'relatorio' });
  const hoje = hojeISO();
  preset.addEventListener('change', () => {
    const v = preset.value;
    if (v === 'tudo') { de.value = ''; ate.value = ''; } else if (v === 'mes') { de.value = `${mesDe(hoje)}-01`; ate.value = hoje; } else if (v === '90') { de.value = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10); ate.value = hoje; } else if (v === 'ano') { de.value = `${hoje.slice(0, 4)}-01-01`; ate.value = hoje; }
    gerar();
  });
  for (const el of [de, ate]) el.addEventListener('change', () => { preset.value = 'custom'; gerar(); });
  let tk = 0;
  async function gerar() {
    const meu = ++tk, tipo = selTipo.value, id = selAluno.value, a = alunos.find((x) => x.id === id), d0 = de.value, a0 = ate.value;
    const cab = h('div', null, prof.nome && h('div', { class: 'meta-rel', style: 'font-weight:600' }, `${prof.nome}${prof.cref ? ` · CREF ${prof.cref}` : ''}`), h('h2', null, TIPOS.find(([v]) => v === tipo)[1]), h('div', { class: 'meta-rel' }, tipo === 'geral' ? (a ? `Aluno: ${a.nome}` : 'Todos os alunos') : a ? `Aluno: ${a.nome}${a.nascimento ? ` · ${idade(a.nascimento)} anos` : ''}` : ''),
      h('div', { class: 'meta-rel' }, `Período: ${d0 || a0 ? `${d0 ? fmtData(d0) : 'início'} a ${a0 ? fmtData(a0) : 'hoje'}` : 'todo o histórico'} · gerado em ${fmtDataHora(new Date().toISOString())}`));
    let corpo;
    if (tipo !== 'geral' && !a) corpo = [vazio('Selecione um aluno.')];
    else if (tipo === 'evolucao') corpo = [...await secAvaliacoes(a, d0, a0), ...await secTreinos(a, d0, a0), ...await secFrequencia(a, d0, a0)];
    else if (tipo === 'avaliacoes') corpo = await secAvaliacoes(a, d0, a0);
    else if (tipo === 'treinos') corpo = await secTreinos(a, d0, a0);
    else if (tipo === 'frequencia') corpo = await secFrequencia(a, d0, a0);
    else if (tipo === 'fin-aluno') corpo = await secFinAluno(a, d0, a0);
    else corpo = await secGeral(alunos, id, d0, a0);
    if (meu !== tk) return;
    doc.replaceChildren(cab, ...corpo, h('p', { class: 'rel-rodape' }, 'Documento confidencial: contém dados pessoais e, possivelmente, dados de saúde protegidos pela LGPD (Lei 13.709/2018). Compartilhe apenas com o próprio aluno ou com autorização dele.'));
  }
  selTipo.addEventListener('change', gerar); selAluno.addEventListener('change', gerar);
  const exportar = () => {
    const titulo = document.title, a = alunos.find((x) => x.id === selAluno.value);
    document.title = `Relatorio-${norm(selTipo.value)}-${a ? norm(a.nome).replace(/\s+/g, '-') : 'geral'}-${hoje}`;
    window.addEventListener('afterprint', () => { document.title = titulo; }, { once: true });
    window.print();
  };
  gerar();
  return {
    title: 'Relatórios', back: params.alunoId ? rotaAluno(params.alunoId, '/financeiro') : '/financeiro', tab: 'financeiro',
    content: h('div', { class: 'page' },
      h('div', { class: 'no-print' }, campo('Relatório', selTipo), campo('Aluno', selAluno), campo('Período', preset), h('div', { class: 'dupla' }, campo('De', de), campo('Até', ate)),
        h('button', { class: 'btn primary block grande', type: 'button', onclick: exportar }, icon('download', 20), 'Exportar PDF / imprimir'),
        h('p', { class: 'nota', style: 'margin:8px 0 14px' }, 'No iPhone, na tela de impressão use “Compartilhar” → “Salvar em Arquivos” para gerar o PDF. O relatório é montado no aparelho; nada é enviado a serviços externos.')),
      doc),
  };
}

export function register() {
  route('/relatorios', view);
  route('/relatorios/:alunoId', view);
}
