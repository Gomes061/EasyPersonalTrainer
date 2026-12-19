/* Evolução por exercício: gráficos em SVG (sem bibliotecas). Só sessões finalizadas, só o mesmo exercício e o mesmo aluno. */
import { h, icon, norm, fmtData } from '../core/ui.js';
import { route } from '../core/router.js';
import { campo, fmtNum, enc, topoAluno, buscarAluno, alunoAusente } from '../core/forms.js';
import { rotaT, hrefT, carregarTudo, comDados, metricas, fmtSerie, ordSerie } from './treino.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...filhos) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...filhos); return e; };
const PERIODOS = [['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['180', 'Últimos 6 meses'], ['365', 'Último ano'], ['0', 'Todo o histórico']];
const curto = (d) => `${d.slice(8)}/${d.slice(5, 7)}`;

// séries: [{cls:'1'|'2', nome, vals:[number|null]}], rotulos por ponto; tipo 'linha' | 'barra'
export function grafico(rotulos, series, tipo = 'linha', titulo = '') {
  const W = 340, H = 170, L = 38, R = 10, T = 12, B = 28, n = rotulos.length;
  const todos = series.flatMap((s) => s.vals).filter((v) => v != null);
  let mn = tipo === 'barra' ? 0 : Math.min(...todos), mx = Math.max(...todos);
  if (mx === mn) { mx += 1; mn = Math.max(0, mn - 1); }
  const pad = tipo === 'barra' ? 0 : (mx - mn) * 0.1; if (tipo !== 'barra') { mn -= pad; mx += pad; }
  const x = (i) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1)), y = (v) => T + (H - T - B) * (1 - (v - mn) / (mx - mn));
  const svg = sv('svg', { class: 'graf', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': titulo });
  for (let k = 0; k <= 3; k++) { const v = mn + ((mx - mn) * k) / 3; svg.append(sv('line', { class: 'eixo', x1: L, x2: W - R, y1: y(v), y2: y(v) }), sv('text', { x: L - 4, y: y(v) + 3, 'text-anchor': 'end' }, fmtNum(Math.round(v * 10) / 10))); }
  const passo = Math.ceil(n / 6);
  rotulos.forEach((r, i) => { if (i % passo === 0 || i === n - 1) svg.append(sv('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, r)); });
  if (tipo === 'barra') {
    const bw = Math.min(28, ((W - L - R) / n) * 0.6);
    series[0].vals.forEach((v, i) => { if (v != null) svg.append(sv('rect', { class: 'barra', x: x(i) - bw / 2, y: y(v), width: bw, height: Math.max(1, y(mn) - y(v)) })); });
  } else for (const s of series) {
    const pts = s.vals.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
    if (pts.length > 1) svg.append(sv('polyline', { class: `l${s.cls}`, points: pts.map((p) => p.join(',')).join(' ') }));
    pts.forEach(([px, py]) => svg.append(sv('circle', { class: `p${s.cls}`, cx: px, cy: py, r: 3.5 })));
  }
  return svg;
}

async function view({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const tudo = await carregarTudo(a.id);
  const fins = new Map(tudo.treinos.filter((t) => t.status === 'finalizado').map((t) => [t.id, t]));
  const nomes = new Map();
  for (const e of tudo.exs.slice().sort((x, y) => (fins.get(x.treinoId)?.data ?? '').localeCompare(fins.get(y.treinoId)?.data ?? ''))) if (fins.has(e.treinoId) && !nomes.has(norm(e.nome)) && tudo.series.some((s) => s.exercicioId === e.id && comDados(s))) nomes.set(norm(e.nome), e.nome); // rótulo = grafia da 1ª ocorrência
  const lista = [...nomes.entries()].sort((x, y) => x[1].localeCompare(y[1]));
  const corpo = h('div');
  const base = { title: 'Evolução', back: rotaT(a.id), tab: 'alunos' };
  const topo = topoAluno(a, 'treino');
  if (!lista.length) return { ...base, content: h('div', { class: 'page' }, ...topo, h('div', { class: 'insuf' }, 'Ainda não há treinos finalizados com séries registradas. Finalize uma sessão para ver a evolução.')) };

  const selEx = h('select', { id: 'ev-ex' }, ...lista.map(([k, n]) => h('option', { value: k }, n)));
  const selPer = h('select', { id: 'ev-per' }, ...PERIODOS.map(([v, r]) => h('option', { value: v }, r)));
  selPer.value = '0';

  const desenhar = () => {
    const lim = selPer.value === '0' ? '' : new Date(Date.now() - Number(selPer.value) * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const pts = [...fins.values()].filter((t) => !lim || t.data >= lim).map((t) => {
      const ex = tudo.exs.filter((e) => e.treinoId === t.id && norm(e.nome) === selEx.value), ser = tudo.series.filter((s) => ex.some((e) => e.id === s.exercicioId) && comDados(s)).sort(ordSerie);
      return { t, ser, m: metricas(ser) };
    }).filter((p) => p.ser.length).sort((x, y) => x.t.data.localeCompare(y.t.data) || x.t.inicio.localeCompare(y.t.inicio));
    corpo.replaceChildren();
    if (!pts.length) { corpo.append(h('div', { class: 'insuf' }, 'Nenhuma sessão deste exercício no período.')); return; }
    const rot = pts.map((p) => curto(p.t.data)), ext = pts.filter((p) => p.m.cargaMax != null);
    const insuf = (txt) => h('div', { class: 'insuf' }, txt);
    const bloco = (tit, nota, graf) => h('div', { class: 'cartao' }, h('div', { class: 'row-title' }, tit), nota && h('div', { class: 'row-sub', style: 'white-space:normal' }, nota), graf);
    const leg = (...l) => h('div', { class: 'leg-graf' }, ...l.map(([c, t]) => h('span', null, h('i', { class: c }), t)));
    const f = [];
    f.push(h('p', { class: 'nota', style: 'margin:0 0 8px' }, `${pts.length} sessão(ões) no período. Cada ponto é uma sessão finalizada deste exercício.`));
    if (pts.length < 2) f.push(insuf('Dados insuficientes: são necessárias ao menos 2 sessões finalizadas do exercício no período para um gráfico confiável.'));
    else {
      f.push(bloco('Carga (kg)', 'Maior carga e carga média das séries com carga externa. Carga maior não significa, por si só, melhora geral.',
        ext.length >= 2 ? [grafico(rot, [{ cls: '1', vals: pts.map((p) => p.m.cargaMax) }, { cls: '2', vals: pts.map((p) => p.m.cargaMedia) }], 'linha', 'Carga'), leg(['', 'Carga máxima'], ['v', 'Carga média'])] : insuf('Menos de 2 sessões com carga externa registrada (peso corporal não entra).')));
      const rp = pts.filter((p) => p.m.repsTotal != null);
      f.push(bloco('Repetições', 'Total e média por série.', rp.length >= 2 ? [grafico(rp.map((p) => curto(p.t.data)), [{ cls: '1', vals: rp.map((p) => p.m.repsTotal) }, { cls: '2', vals: rp.map((p) => p.m.repsMedia) }], 'linha', 'Repetições'), leg(['', 'Total'], ['v', 'Média por série'])] : insuf('Dados insuficientes.')));
      const vo = pts.filter((p) => p.m.volume != null);
      f.push(bloco('Volume (kg)', 'Σ repetições × carga das séries com carga externa. Séries de peso corporal ou sem carga informada ficam fora.', vo.length >= 2 ? grafico(vo.map((p) => curto(p.t.data)), [{ cls: '1', vals: vo.map((p) => p.m.volume) }], 'barra', 'Volume') : insuf('Dados insuficientes: menos de 2 sessões com volume calculável.')));
      const rr = pts.filter((p) => p.m.rpeMedia != null);
      const mediaGeral = rr.length ? Math.round((rr.reduce((t, p) => t + p.m.rpeMedia, 0) / rr.length) * 100) / 100 : null;
      f.push(bloco('RPE', mediaGeral != null ? `RPE médio por sessão. Média do período: ${fmtNum(mediaGeral)}.` : '', rr.length >= 2 ? grafico(rr.map((p) => curto(p.t.data)), [{ cls: '1', vals: rr.map((p) => p.m.rpeMedia) }], 'linha', 'RPE') : insuf('Dados insuficientes: RPE em menos de 2 sessões.')));
    }
    f.push(h('h3', { class: 'sec' }, 'Dados'), h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela centro' }, h('thead', null, h('tr', null, ...['Data', 'Séries', 'Carga máx.', 'Reps', 'Volume', 'RPE'].map((x) => h('th', null, x)))),
      h('tbody', null, ...pts.slice().reverse().map((p) => h('tr', null, h('td', null, fmtData(p.t.data)), h('td', null, p.m.n), h('td', null, p.m.cargaMax != null ? fmtNum(p.m.cargaMax) : p.m.nPC ? 'PC' : '—'), h('td', null, p.m.repsTotal ?? '—'), h('td', null, p.m.volume != null ? fmtNum(p.m.volume) : '—'), h('td', null, p.m.rpeMedia != null ? fmtNum(p.m.rpeMedia) : '—')))))));

    // Comparação de duas sessões
    const opt = pts.map((p, i) => h('option', { value: i }, `${fmtData(p.t.data)} · ${p.t.nome}`));
    const sa = h('select', { id: 'cmp-a' }, ...opt.map((o) => o.cloneNode(true))), sb = h('select', { id: 'cmp-b' }, ...opt.map((o) => o.cloneNode(true)));
    sa.value = String(Math.max(0, pts.length - 2)); sb.value = String(pts.length - 1);
    const res = h('div');
    const cmp = () => {
      const A = pts[sa.value], B = pts[sb.value];
      if (!A || !B || A === B) { res.replaceChildren(insuf('Escolha duas sessões diferentes.')); return; }
      const d = (k) => (A.m[k] != null && B.m[k] != null ? `${B.m[k] - A.m[k] > 0 ? '+' : ''}${fmtNum(Math.round((B.m[k] - A.m[k]) * 100) / 100)}` : '—');
      const v = (m, k) => (m[k] != null ? fmtNum(m[k]) : '—');
      const linhas = [['Carga máx. (kg)', 'cargaMax'], ['Carga média (kg)', 'cargaMedia'], ['Reps totais', 'repsTotal'], ['Volume (kg)', 'volume'], ['RPE médio', 'rpeMedia']];
      res.replaceChildren(h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela centro' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, curto(A.t.data)), h('th', null, curto(B.t.data)), h('th', null, 'Diferença'))),
        h('tbody', null, ...linhas.map(([r, k]) => h('tr', null, h('td', null, r), h('td', null, v(A.m, k)), h('td', null, v(B.m, k)), h('td', { class: 'delta' }, d(k))))))),
        ...[A, B].map((p) => h('div', { class: 'ref' }, h('b', null, fmtData(p.t.data)), ...p.ser.map((s) => h('div', null, `Série ${s.numero}: ${fmtSerie(s)}`)))),
        h('p', { class: 'nota' }, 'Diferença = segunda sessão − primeira. É apenas numérica; interprete conforme o objetivo do treino.'));
    };
    sa.addEventListener('change', cmp); sb.addEventListener('change', cmp); cmp();
    f.push(h('h3', { class: 'sec' }, 'Comparar duas sessões'), pts.length < 2 ? insuf('São necessárias 2 sessões para comparar.') : h('div', { class: 'cartao' }, campo('Sessão 1', sa), campo('Sessão 2', sb), res));
    corpo.append(...f);
  };
  selEx.addEventListener('change', desenhar); selPer.addEventListener('change', desenhar); desenhar();
  return { ...base, content: h('div', { class: 'page' }, ...topo, campo('Exercício', selEx), campo('Período', selPer), corpo, h('a', { class: 'btn block', href: hrefT(a.id, '/historico') }, 'Histórico')) };
}

export function register() { route('/alunos/:id/treino/evolucao', view); }
