/* Aba Treinamento: iniciar sessão (planejada ou avulsa), registrar exercícios e séries uma a uma,
   consultar a última sessão e finalizar. O que foi PLANEJADO (etapa 3) nunca é alterado aqui:
   o treino guarda um retrato do prescrito e todo o realizado em stores próprios (treinos, treinoExercicios, series). */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, norm, hojeISO, fmtData, fmtDataHora, confirmar, toast } from '../core/ui.js';
import { campo, numero, fmtNum, emTexto, cheio, enc, inteiro, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente } from '../core/forms.js';
import { paginaForm, dupla, ordC, ordN, atual, periodo } from './periodizacao.js';

/* ---------- Utilitários compartilhados (usados por historico.js e evolucao.js) ---------- */
export const rotaT = (id, fim = '') => rotaAluno(id, `/treino${fim}`);
export const hrefT = (id, fim = '') => `#${rotaT(id, fim)}`;
export const agoraIso = () => new Date().toISOString();
export const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
export const ordSerie = (a, b) => (a.numero ?? 0) - (b.numero ?? 0);
export const ordEx = (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0);
export const r2 = (n) => Math.round(n * 100) / 100;
export const media = (l) => l.reduce((t, x) => t + x, 0) / l.length;
export const comDados = (s) => s.reps != null || s.carga != null || !!s.semCarga || s.rpe != null;
export const ehExt = (s) => !s.semCarga && s.carga != null && s.carga > 0; // carga externa "convencional"

export async function carregarTudo(alunoId) {
  const [treinos, exs, series] = await Promise.all(['treinos', 'treinoExercicios', 'series'].map((s) => db.porIndice(s, 'alunoId', alunoId)));
  return { treinos, exs, series };
}

// Métricas de UM exercício em UMA sessão. Volume = Σ repetições × carga, só séries com carga externa.
export function metricas(series) {
  const ok = series.filter(comDados);
  const ext = ok.filter(ehExt), cReps = ok.filter((s) => s.reps != null), rpes = ok.filter((s) => s.rpe != null).map((s) => s.rpe);
  const vol = ext.filter((s) => s.reps > 0).reduce((t, s) => t + s.reps * s.carga, 0);
  return {
    n: ok.length, nExt: ext.length, nPC: ok.filter((s) => s.semCarga).length, nSemInfo: ok.filter((s) => !s.semCarga && s.carga == null).length,
    volume: ext.some((s) => s.reps > 0) ? r2(vol) : null,
    cargaMax: ext.length ? Math.max(...ext.map((s) => s.carga)) : null, cargaMedia: ext.length ? r2(media(ext.map((s) => s.carga))) : null,
    repsTotal: cReps.length ? cReps.reduce((t, s) => t + s.reps, 0) : null, repsMedia: cReps.length ? r2(media(cReps.map((s) => s.reps))) : null,
    rpeMedia: rpes.length ? r2(media(rpes)) : null,
  };
}
export const fmtSerie = (s) => [s.reps != null ? `${s.reps} rep.` : '— rep.', s.semCarga ? 'peso corporal' : s.carga != null ? `${fmtNum(s.carga)} kg` : 'carga —', `RPE ${s.rpe != null ? fmtNum(s.rpe) : '—'}`].join(' · ');

export function ultimoRegistro(nome, treino, tudo) {
  const k = norm(nome);
  return tudo.exs.filter((e) => e.treinoId !== treino.id && norm(e.nome) === k)
    .map((e) => ({ e, t: tudo.treinos.find((t) => t.id === e.treinoId), ser: tudo.series.filter((s) => s.exercicioId === e.id && comDados(s)).sort(ordSerie) }))
    .filter((x) => x.t && x.ser.length && (x.t.data < treino.data || (x.t.data === treino.data && x.t.inicio < treino.inicio)))
    .sort((x, y) => y.t.data.localeCompare(x.t.data) || y.t.inicio.localeCompare(x.t.inicio))[0] ?? null;
}

const textoPlano = (x) => [`${x.series ?? '?'} × ${x.reps || '?'}`, x.intensidade, x.alvoTipo && x.alvoValor && `${x.alvoTipo} ${x.alvoValor}`, x.descanso && `desc. ${x.descanso}`, x.tempo && `tempo ${x.tempo}`, x.metodo].filter(cheio).join(' · ');
let abertoId = null; // exercício aberto na tela de registro (sobrevive às re-renderizações)

/* ---------- Tela principal da aba ---------- */
async function viewMain({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const tudo = await carregarTudo(a.id);
  const [planos, ciclos, sessoes, prescs] = await Promise.all(['planejamentos', 'ciclos', 'sessoes', 'prescricoes'].map((s) => db.porIndice(s, 'alunoId', a.id)));
  const andamento = tudo.treinos.filter((t) => t.status === 'andamento').sort((x, y) => y.inicio.localeCompare(x.inicio));
  const ultimos = tudo.treinos.filter((t) => t.status === 'finalizado').sort((x, y) => y.data.localeCompare(x.data) || y.inicio.localeCompare(x.inicio)).slice(0, 5);
  const resumoT = (t) => { const es = tudo.exs.filter((e) => e.treinoId === t.id); const ns = tudo.series.filter((s) => s.treinoId === t.id && comDados(s)).length; return `${fmtData(t.data)} · ${es.length} exerc. · ${ns} série(s)${t.duracaoMin ? ` · ${t.duracaoMin} min` : ''}`; };

  const dataEl = h('input', { id: 'data-treino', type: 'date', max: hojeISO(), value: hojeISO() });
  const planosAt = planos.filter((p) => !p.arquivado && sessoes.some((s) => s.planoId === p.id)).sort((x, y) => (x.status === 'andamento' ? 0 : 1) - (y.status === 'andamento' ? 0 : 1) || (y.inicio || '').localeCompare(x.inicio || ''));
  const selPlano = h('select', { id: 'sel-plano', 'aria-label': 'Periodização' }, ...planosAt.map((p) => h('option', { value: p.id }, `${p.nome}${p.status === 'andamento' ? ' (em andamento)' : ''}`)));
  const selSessao = h('select', { id: 'sel-sessao', 'aria-label': 'Sessão planejada' });
  const dica = h('p', { class: 'nota', style: 'margin:8px 0 0' });
  const preencherSessoes = () => {
    const p = planosAt.find((x) => x.id === selPlano.value);
    selSessao.replaceChildren();
    if (!p) return;
    const micros = ciclos.filter((c) => c.planoId === p.id && c.tipo === 'micro').sort(ordC);
    const diaIdx = (new Date().getDay() + 6) % 7;
    let padrao = null, hojeTxt = '';
    for (const m of micros) {
      const ss = sessoes.filter((s) => s.cicloId === m.id).sort(ordN);
      if (!ss.length) continue;
      selSessao.append(h('optgroup', { label: `${atual(m) ? '★ ' : ''}${m.nome} (${periodo(m)})` }, ...ss.map((s) => h('option', { value: s.id }, `${s.ordem ?? ''}. ${s.nome}`))));
      if (atual(m) && !padrao) {
        const sid = m.dias?.[diaIdx];
        const sh = ss.find((s) => s.id === sid);
        padrao = sh?.id ?? ss[0].id; hojeTxt = sh ? `Sessão de hoje na semana atual: ${sh.nome}.` : 'Hoje não há sessão definida na semana atual; escolha a sessão.';
      }
    }
    if (padrao) selSessao.value = padrao;
    dica.textContent = hojeTxt;
  };
  selPlano.addEventListener('change', preencherSessoes);
  preencherSessoes();

  const criar = async (opc) => {
    if (andamento.length && !(await confirmar({ titulo: 'Já há treino em andamento', mensagem: 'Existe um treino em andamento deste aluno. Iniciar outro mesmo assim?', rotulo: 'Iniciar outro' }))) return;
    if (!dataEl.value || dataEl.value > hojeISO()) { toast('Informe uma data válida (não futura).', 'erro'); return; }
    const id = uid(), agora = agoraIso();
    const base = { id, alunoId: a.id, data: dataEl.value, inicio: agora, fim: null, duracaoMin: null, status: 'andamento', obs: '', correcoes: [], criadoEm: agora, atualizadoEm: agora };
    const pares = [];
    if (opc.sessao) {
      const s = opc.sessao, m = ciclos.find((c) => c.id === s.cicloId), p = planos.find((x) => x.id === s.planoId);
      const px = prescs.filter((x) => x.sessaoId === s.id).sort(ordN);
      Object.assign(base, { tipo: 'planejada', nome: s.nome, planoId: p?.id ?? null, planoNome: p?.nome ?? '', microId: m?.id ?? null, microNome: m?.nome ?? '', sessaoId: s.id, sessaoNome: s.nome,
        planejados: px.map((x) => ({ prescricaoId: x.id, nome: x.exercicio, series: x.series ?? null, reps: x.reps ?? '', texto: textoPlano(x) })) });
      px.forEach((x, i) => {
        const eid = uid();
        pares.push(['treinoExercicios', { id: eid, alunoId: a.id, treinoId: id, nome: x.exercicio, grupo: '', seriesPlan: x.series ?? null, repsPlan: x.reps ?? '', planoTexto: textoPlano(x), obs: x.obs ?? '', ordem: i + 1, status: 'pendente', prescricaoId: x.id, criadoEm: agora, atualizadoEm: agora }]);
        for (let n = 1; n <= Math.min(x.series ?? 1, 20); n++) pares.push(['series', serieVazia(a.id, id, eid, n)]);
      });
    } else Object.assign(base, { tipo: 'avulsa', nome: opc.nome || 'Treino avulso', planoId: null, planoNome: '', microId: null, microNome: '', sessaoId: null, sessaoNome: '', planejados: [] });
    await db.putMany([['treinos', base], ...pares]);
    abertoId = null;
    go(rotaT(a.id, `/sessao/${enc(id)}`));
  };
  const nomeAvulso = h('input', { id: 'nome-avulso', type: 'text', maxlength: 80, placeholder: 'Nome (opcional)', autocapitalize: 'sentences' });

  return {
    title: 'Treinamento', back: '/alunos', tab: 'alunos',
    content: h('div', { class: 'page' }, ...topoAluno(a, 'treino'),
      andamento.length > 0 && h('div', null, h('h3', { class: 'sec' }, 'Em andamento'), h('div', { class: 'grupo' }, ...andamento.map((t) => h('a', { class: 'row', href: hrefT(a.id, `/sessao/${enc(t.id)}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.nome), h('div', { class: 'row-sub' }, `${fmtData(t.data)} · iniciado às ${hora(t.inicio)}`)), h('span', { class: 'badge st-andamento' }, 'Continuar'))))),
      h('h3', { class: 'sec' }, 'Sessão planejada'),
      h('div', { class: 'cartao' },
        planosAt.length ? [campo('Periodização', selPlano), campo('Sessão', selSessao), dica, campo('Data', dataEl),
          h('button', { class: 'btn primary block grande', type: 'button', onclick: () => { const s = sessoes.find((x) => x.id === selSessao.value); if (s) criar({ sessao: s }); else toast('Escolha uma sessão.', 'erro'); } }, icon('play', 20), 'Iniciar treino')]
          : [h('p', null, 'Nenhum planejamento com sessões cadastradas. Crie sessões na aba Periodização ou use um treino avulso.'), campo('Data', dataEl)]),
      h('h3', { class: 'sec' }, 'Treino avulso'),
      h('div', { class: 'cartao' }, campo('Nome do treino', nomeAvulso), h('button', { class: 'btn block grande', type: 'button', onclick: () => criar({ nome: nomeAvulso.value.trim() }) }, 'Iniciar treino avulso')),
      h('div', { class: 'barra' }, h('a', { class: 'btn', href: hrefT(a.id, '/historico') }, 'Histórico'), h('a', { class: 'btn', href: hrefT(a.id, '/evolucao') }, 'Evolução')),
      ultimos.length > 0 && h('div', null, h('h3', { class: 'sec' }, 'Últimos treinos'), h('div', { class: 'grupo' }, ...ultimos.map((t) => h('a', { class: 'row', href: hrefT(a.id, `/detalhe/${enc(t.id)}`) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, t.nome), h('div', { class: 'row-sub' }, resumoT(t))), h('span', { class: 'chev' }, icon('chevron', 20))))))),
  };
}

const serieVazia = (alunoId, treinoId, exercicioId, numero) => ({ id: uid(), alunoId, treinoId, exercicioId, numero, reps: null, carga: null, semCarga: false, rpe: null, obs: '', criadoEm: agoraIso(), atualizadoEm: agoraIso() });

/* ---------- Cronômetro de descanso (barra fixa na tela de registro) ---------- */
let tFim = 0, tCtx = null, tIv = null, tEl = null;
function apito() {
  try { const o = tCtx.createOscillator(), g = tCtx.createGain(); o.connect(g); g.connect(tCtx.destination); o.frequency.value = 880; g.gain.value = 0.25; o.start(); o.stop(tCtx.currentTime + 0.5); } catch { /* sem áudio */ }
  navigator.vibrate?.([200, 100, 200]);
}
function cronometro() {
  if (tEl?.isConnected) return;
  const vis = h('span', { class: 't-vis', 'aria-live': 'polite' }, 'Descanso');
  const mm = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const parar = () => { tFim = 0; vis.textContent = 'Descanso'; tEl.classList.remove('fim'); };
  const iniciar = (s) => { try { tCtx ??= new (window.AudioContext || window.webkitAudioContext)(); tCtx.resume(); } catch { /* sem áudio */ } tFim = Date.now() + s * 1000; tEl.classList.remove('fim'); };
  tEl = h('div', { class: 'timer', role: 'group', 'aria-label': 'Cronômetro de descanso' }, vis, ...[60, 90, 120].map((s) => h('button', { class: 'mini', type: 'button', onclick: () => iniciar(s) }, mm(s))), h('button', { class: 'mini', type: 'button', 'aria-label': 'Parar cronômetro', onclick: parar }, '✕'));
  document.body.append(tEl); document.body.classList.add('com-timer');
  const limpar = () => { if (/\/treino\/sessao\/[^/]+$/.test(location.hash)) return; clearInterval(tIv); tEl.remove(); document.body.classList.remove('com-timer'); tFim = 0; window.removeEventListener('hashchange', limpar); };
  window.addEventListener('hashchange', limpar);
  clearInterval(tIv);
  tIv = setInterval(() => {
    if (!tFim) return;
    const r = Math.ceil((tFim - Date.now()) / 1000);
    if (r > 0) vis.textContent = mm(r); else { tFim = 0; vis.textContent = 'Descanso concluído'; tEl.classList.add('fim'); apito(); }
  }, 250);
}

/* ---------- Tela de registro (sessão) ---------- */
async function viewSessao({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  let treino = await db.get('treinos', params.tid);
  if (!treino || treino.alunoId !== a.id) return registroAusente(rotaT(a.id));
  const tudo = await carregarTudo(a.id);
  const fin = () => treino.status === 'finalizado';
  const lista = () => tudo.exs.filter((e) => e.treinoId === treino.id).sort(ordEx);
  const serDe = (e) => tudo.series.filter((s) => s.exercicioId === e.id).sort(ordSerie);
  const recarregar = () => replace(location.hash.slice(1));

  // Grava e, em sessão já finalizada, registra a correção (nada é alterado em silêncio).
  const persistir = async (pares, logs = []) => {
    if (fin() && logs.length) { treino = { ...treino, correcoes: [...(treino.correcoes ?? []), ...logs.map((l) => ({ em: agoraIso(), ...l }))], atualizadoEm: agoraIso() }; pares.push(['treinos', treino]); }
    await db.putMany(pares);
  };
  const CAMPOS = [['reps', 'repetições'], ['carga', 'carga (kg)'], ['semCarga', 'peso corporal'], ['rpe', 'RPE'], ['obs', 'observação']];
  const val = (v) => (v == null || v === '' ? '—' : v === true ? 'sim' : v === false ? 'não' : fmtNum(v) || String(v));

  async function gravarSerie(ex, s, novo) {
    const logs = CAMPOS.filter(([k]) => (s[k] ?? (k === 'obs' ? '' : null)) !== (novo[k] ?? (k === 'obs' ? '' : null))).map(([k, r]) => ({ ex: ex.nome, serie: s.numero, campo: r, de: val(s[k]), para: val(novo[k]) }));
    Object.assign(s, novo, { atualizadoEm: agoraIso() });
    await persistir([['series', s]], comDados(s) || logs.length ? logs : []);
  }

  const cartaoTopo = h('div', { class: 'cartao cartao-topo' });
  const tempo = h('span');
  const desenharTopo = () => {
    const es = lista(), feitos = es.filter((e) => e.status === 'finalizado').length;
    cartaoTopo.replaceChildren(h('div', { class: 'row-title', style: 'white-space:normal' }, treino.nome),
      h('div', { class: 'row-sub' }, `${fmtData(treino.data)} · início ${hora(treino.inicio)}${fin() ? ` · fim ${hora(treino.fim)}` : ''} · `, tempo),
      h('div', { class: 'row-sub' }, `${feitos} de ${es.length} exercício(s) finalizado(s)${treino.planoNome ? ` · ${treino.planoNome} › ${treino.microNome}` : ''}`));
    const t = () => { tempo.textContent = fin() ? (treino.duracaoMin ? `${treino.duracaoMin} min` : '') : treino.data === hojeISO() ? `${Math.max(0, Math.round((Date.now() - Date.parse(treino.inicio)) / 60000))} min` : ''; if (!document.body.contains(tempo)) clearInterval(iv); };
    const iv = setInterval(t, 20000); t();
  };

  const painel = (ex) => {
    const det = h('details', { class: 'acordeao ex', open: abertoId === ex.id });
    const resumoSub = h('div', { class: 'resumo-sec' }), badge = h('span'), corpo = h('div', { class: 'acordeao-corpo' }), status = h('span', { class: 'salvo', 'aria-live': 'polite' });
    det.append(h('summary', null, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: 'white-space:normal' }, ex.nome), resumoSub), badge, h('span', { class: 'chev' }, icon('chevron', 20))), corpo);
    det.addEventListener('toggle', () => { if (det.open) { abertoId = ex.id; document.querySelectorAll('details.ex[open]').forEach((o) => { if (o !== det) o.open = false; }); } else if (abertoId === ex.id) abertoId = null; });
    const atualizarResumo = () => {
      const m = metricas(serDe(ex));
      resumoSub.textContent = [ex.grupo, ex.planoTexto ? `plan.: ${ex.planoTexto}` : ex.seriesPlan ? `plan.: ${ex.seriesPlan} × ${ex.repsPlan || '?'}` : '', m.n ? `${m.n} série(s)${m.volume != null ? ` · ${fmtNum(m.volume)} kg` : ''}` : ''].filter(Boolean).join(' · ');
      badge.className = `badge ${ex.status === 'finalizado' ? 'st-concluido' : m.n ? 'st-andamento' : 'st-planejado'}`;
      badge.textContent = ex.status === 'finalizado' ? 'Feito' : m.n ? 'Em registro' : 'Pendente';
    };
    const marcarSalvo = () => { status.textContent = 'Salvo ✓'; clearTimeout(marcarSalvo.t); marcarSalvo.t = setTimeout(() => { status.textContent = ''; }, 1500); };

    const novaSerie = async (base) => {
      const ser = serDe(ex), s = { ...serieVazia(a.id, treino.id, ex.id, (ser.at(-1)?.numero ?? 0) + 1), ...(base ? { reps: base.reps, carga: base.carga, semCarga: base.semCarga } : {}) };
      tudo.series.push(s);
      await persistir([['series', s]], [{ ex: ex.nome, acao: 'adicionou série', serie: s.numero }]);
      desenhar(); marcarSalvo();
    };
    const removerSerie = async (s) => {
      if (fin() && comDados(s) && !(await confirmar({ titulo: 'Remover série?', mensagem: `Série ${s.numero} (${fmtSerie(s)}). A remoção ficará registrada nas correções da sessão.`, rotulo: 'Remover', perigo: true }))) return;
      const resto = serDe(ex).filter((x) => x.id !== s.id), logs = [{ ex: ex.nome, acao: 'removeu série', serie: s.numero, det: fmtSerie(s) }];
      tudo.series = tudo.series.filter((x) => x.id !== s.id);
      resto.forEach((x, i) => { x.numero = i + 1; });
      await db.removeMany([['series', s.id]]);
      await persistir(resto.map((x) => ['series', x]), logs);
      desenhar();
    };

    const linha = (s) => {
      const reps = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'reps', 'aria-label': `Série ${s.numero}, repetições`, value: s.reps ?? '' });
      const carga = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'kg', 'aria-label': `Série ${s.numero}, carga em kg`, value: emTexto(s.carga), disabled: s.semCarga });
      const rpe = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0–10', 'aria-label': `Série ${s.numero}, RPE`, value: emTexto(s.rpe) });
      const obs = h('input', { class: 'obs', type: 'text', placeholder: 'Observação da série', 'aria-label': `Série ${s.numero}, observação`, value: s.obs ?? '', hidden: !s.obs });
      let t;
      const ler = () => {
        const r = inteiro(reps.value, 0, 999), c = s.semCarga ? null : numero(carga.value), p = numero(rpe.value);
        const ruim = { reps: Number.isNaN(r), carga: c != null && (Number.isNaN(c) || c < 0 || c > 1000), rpe: p != null && (Number.isNaN(p) || p < 0 || p > 10) };
        reps.setAttribute('aria-invalid', String(ruim.reps)); carga.setAttribute('aria-invalid', String(ruim.carga)); rpe.setAttribute('aria-invalid', String(ruim.rpe));
        return Object.values(ruim).some(Boolean) ? null : { reps: r, carga: c, rpe: p, obs: obs.value.trim() };
      };
      const agendar = () => { clearTimeout(t); const v = ler(); if (!v) { status.textContent = 'Valor inválido (não salvo)'; return; } t = setTimeout(async () => { await gravarSerie(ex, s, v); atualizarResumo(); marcarSalvo(); }, 350); };
      for (const el of [reps, carga, rpe, obs]) el.addEventListener('input', agendar);
      const pc = h('button', { class: 'mini', type: 'button', 'aria-pressed': String(!!s.semCarga), onclick: async () => {
        const novo = !s.semCarga; carga.disabled = novo; if (novo) carga.value = ''; pc.setAttribute('aria-pressed', String(novo));
        await gravarSerie(ex, s, { semCarga: novo, carga: novo ? null : numero(carga.value) ?? null }); atualizarResumo(); marcarSalvo();
      } }, 'Peso corporal');
      return [h('div', { class: 'serie' }, h('span', { class: 'n' }, s.numero), reps, carga, rpe),
        h('div', { class: 'serie-acoes' }, pc,
          h('button', { class: 'mini', type: 'button', onclick: () => { obs.hidden = !obs.hidden; if (!obs.hidden) obs.focus(); } }, 'Obs.'),
          h('button', { class: 'mini', type: 'button', 'aria-label': `Duplicar série ${s.numero}`, onclick: () => { const v = ler() ?? {}; novaSerie({ reps: v.reps ?? s.reps, carga: s.semCarga ? null : v.carga ?? s.carga, semCarga: s.semCarga }); } }, icon('copy', 16), 'Duplicar'),
          h('button', { class: 'mini perigo', type: 'button', 'aria-label': `Remover série ${s.numero}`, onclick: () => removerSerie(s) }, icon('trash', 16)), obs)];
    };

    const mover = async (delta) => {
      const es = lista(), i = es.findIndex((e) => e.id === ex.id), j = i + delta;
      if (j < 0 || j >= es.length) return;
      [es[i], es[j]] = [es[j], es[i]];
      es.forEach((e, k) => { e.ordem = k + 1; });
      await persistir(es.map((e) => ['treinoExercicios', e]), [{ ex: ex.nome, acao: 'reordenou exercícios' }]);
      abertoId = ex.id; recarregar();
    };
    const duplicarEx = async () => {
      const es = lista(), novo = { ...ex, id: uid(), ordem: es.length + 1, status: 'pendente', prescricaoId: null, criadoEm: agoraIso(), atualizadoEm: agoraIso() };
      const ns = Math.max(1, serDe(ex).length), sv = Array.from({ length: ns }, (_, i) => serieVazia(a.id, treino.id, novo.id, i + 1));
      await persistir([['treinoExercicios', novo], ...sv.map((s) => ['series', s])], [{ ex: ex.nome, acao: 'duplicou exercício' }]);
      toast('Exercício duplicado (séries em branco)'); abertoId = novo.id; recarregar();
    };
    const excluirEx = async () => {
      const ser = serDe(ex), ok = await confirmar({ titulo: 'Excluir exercício?', mensagem: `“${ex.nome}” e ${ser.length} série(s) registrada(s) serão apagados deste treino.${fin() ? ' A exclusão ficará registrada nas correções.' : ''}`, rotulo: 'Excluir', perigo: true });
      if (!ok) return;
      await db.removeMany([['treinoExercicios', ex.id], ...ser.map((s) => ['series', s.id])]);
      if (fin()) { treino = { ...treino, correcoes: [...(treino.correcoes ?? []), { em: agoraIso(), ex: ex.nome, acao: 'removeu exercício', det: ser.filter(comDados).map(fmtSerie).join(' | ') }], atualizadoEm: agoraIso() }; await db.put('treinos', treino); }
      abertoId = null; toast('Exercício excluído'); recarregar();
    };
    const alternarFeito = async () => {
      ex.status = ex.status === 'finalizado' ? 'pendente' : 'finalizado'; ex.atualizadoEm = agoraIso();
      await db.put('treinoExercicios', ex);
      if (ex.status === 'finalizado') { abertoId = null; det.open = false; }
      atualizarResumo(); desenharTopo(); desenhar();
    };

    const desenhar = () => {
      const ser = serDe(ex), ref = ultimoRegistro(ex.nome, treino, tudo);
      corpo.replaceChildren(
        ex.planoTexto && h('div', { class: 'nota', style: 'margin:12px 0 0' }, `Planejado: ${ex.planoTexto}`),
        ex.obs && h('div', { class: 'nota', style: 'margin:4px 0 0' }, `Obs. técnicas: ${ex.obs}`),
        ref ? h('div', { class: 'ref' }, h('b', null, `Última sessão (${fmtData(ref.t.data)})`), ...ref.ser.map((s) => h('div', null, `Série ${s.numero}: ${fmtSerie(s).replace(/ rep\./, ' repetições')}`)),
          h('a', { href: hrefT(a.id, `/detalhe/${enc(ref.t.id)}`) }, 'Abrir essa sessão')) : h('div', { class: 'ref' }, 'Sem registro anterior deste exercício.'),
        h('div', { class: 'serie-cab' }, h('span'), h('span', null, 'Repetições'), h('span', null, 'Carga (kg)'), h('span', null, 'RPE')),
        ...ser.flatMap(linha),
        h('div', { class: 'barra' }, h('button', { class: 'btn primary grande', type: 'button', onclick: () => novaSerie(ser.at(-1)) }, icon('plus', 20), 'Série'),
          ref && !ser.some(comDados) && h('button', { class: 'btn grande', type: 'button', onclick: async () => {
            for (const s of ser) tudo.series = tudo.series.filter((x) => x.id !== s.id);
            if (ser.length) await db.removeMany(ser.map((s) => ['series', s.id]));
            const novas = ref.ser.map((r, i) => ({ ...serieVazia(a.id, treino.id, ex.id, i + 1), reps: r.reps, carga: r.carga, semCarga: r.semCarga })); // copia valores; o registro anterior permanece intacto
            tudo.series.push(...novas); await persistir(novas.map((s) => ['series', s]), [{ ex: ex.nome, acao: 'copiou séries da última sessão' }]); desenhar(); atualizarResumo();
          } }, 'Copiar da última')),
        status,
        h('div', { class: 'ex-barra' },
          h('button', { class: 'mini', type: 'button', onclick: alternarFeito }, icon('check', 16), ex.status === 'finalizado' ? 'Reabrir exercício' : 'Finalizar exercício'),
          h('a', { class: 'mini', href: hrefT(a.id, `/sessao/${enc(treino.id)}/ex/${enc(ex.id)}`), 'aria-label': 'Editar exercício' }, icon('pencil', 16)),
          h('button', { class: 'mini', type: 'button', 'aria-label': 'Duplicar exercício', onclick: duplicarEx }, icon('copy', 16)),
          h('button', { class: 'mini', type: 'button', 'aria-label': 'Subir exercício', onclick: () => mover(-1) }, icon('up', 16)),
          h('button', { class: 'mini', type: 'button', 'aria-label': 'Descer exercício', onclick: () => mover(1) }, icon('down', 16)),
          h('button', { class: 'mini perigo', type: 'button', 'aria-label': 'Excluir exercício', onclick: excluirEx }, icon('trash', 16))));
      atualizarResumo();
    };
    desenhar();
    return det;
  };

  const obsGeral = h('textarea', { id: 'obs-geral', rows: 3, placeholder: 'Observações gerais da sessão', value: treino.obs ?? '' });
  let tObs;
  obsGeral.addEventListener('input', () => { clearTimeout(tObs); tObs = setTimeout(async () => {
    const de = treino.obs ?? '', para = obsGeral.value.trim();
    treino = { ...treino, obs: para, atualizadoEm: agoraIso() };
    if (fin() && de !== para) treino.correcoes = [...(treino.correcoes ?? []), { em: agoraIso(), acao: 'editou observações gerais', de: de || '—', para: para || '—' }];
    await db.put('treinos', treino);
  }, 400); });

  const finalizar = async () => {
    const es = lista(), vazias = tudo.series.filter((s) => s.treinoId === treino.id && !comDados(s));
    const semReg = es.filter((e) => !serDe(e).some(comDados)).length, naoFeitos = es.filter((e) => e.status !== 'finalizado').length;
    const ok = await confirmar({ titulo: 'Finalizar sessão?', rotulo: 'Finalizar', mensagem: [naoFeitos ? `${naoFeitos} exercício(s) não marcado(s) como finalizado.` : '', semReg ? `${semReg} exercício(s) sem nenhuma série registrada (ficarão como pendentes).` : '', vazias.length ? `${vazias.length} série(s) em branco serão removidas.` : '', 'O horário de término será registrado agora. Você poderá corrigir depois; as correções ficam registradas.'].filter(Boolean).join(' ') });
    if (!ok) return;
    const fim = agoraIso();
    if (vazias.length) await db.removeMany(vazias.map((s) => ['series', s.id]));
    treino = { ...treino, status: 'finalizado', fim, duracaoMin: treino.data === hojeISO() ? Math.max(1, Math.round((Date.parse(fim) - Date.parse(treino.inicio)) / 60000)) : null, obs: obsGeral.value.trim(), atualizadoEm: fim };
    await db.put('treinos', treino);
    toast('Sessão finalizada'); replace(rotaT(a.id, `/detalhe/${enc(treino.id)}`), true);
  };

  desenharTopo();
  if (!fin()) cronometro();
  const corrigindo = fin() && h('div', { class: 'cartao aviso' }, h('p', null, 'Sessão finalizada. Qualquer alteração fica registrada na lista de correções; o registro original não é apagado em silêncio.'), h('a', { class: 'btn pequeno', href: hrefT(a.id, `/detalhe/${enc(treino.id)}`) }, 'Ver resumo'));
  return {
    title: fin() ? 'Corrigir registro' : 'Treino', back: fin() ? rotaT(a.id, `/detalhe/${enc(treino.id)}`) : rotaT(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, cartaoTopo, corrigindo,
      ...lista().map(painel),
      lista().length === 0 && h('p', { class: 'nota' }, 'Nenhum exercício ainda. Adicione o primeiro abaixo.'),
      h('a', { class: 'btn block grande', href: hrefT(a.id, `/sessao/${enc(treino.id)}/ex/novo`) }, icon('plus', 20), 'Adicionar exercício'),
      h('h3', { class: 'sec' }, 'Observações gerais'), campo('Observações gerais', obsGeral),
      !fin() && h('button', { class: 'btn primary block grande', type: 'button', onclick: finalizar }, icon('check', 20), 'Finalizar sessão')),
  };
}

/* ---------- Formulário de exercício (adicionar/editar) ---------- */
async function viewFormEx({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const treino = await db.get('treinos', params.tid);
  if (!treino || treino.alunoId !== a.id) return registroAusente(rotaT(a.id));
  const tudo = await carregarTudo(a.id), prescs = await db.porIndice('prescricoes', 'alunoId', a.id);
  const editando = params.eid != null;
  const base = editando ? tudo.exs.find((e) => e.id === params.eid && e.treinoId === treino.id) : null;
  if (editando && !base) return registroAusente(rotaT(a.id, `/sessao/${enc(treino.id)}`));
  const voltar = rotaT(a.id, `/sessao/${enc(treino.id)}`), fin = treino.status === 'finalizado';
  const nomes = [...new Set([...tudo.exs.map((e) => e.nome), ...prescs.map((p) => p.exercicio)])].sort((x, y) => x.localeCompare(y));
  const grupos = [...new Set(tudo.exs.map((e) => e.grupo).filter(cheio))].sort();
  const defs = [{ k: 'nome', rot: 'Nome do exercício *', tipo: 'texto', max: 100, lista: 'l-nomes', dica: 'Use sempre o mesmo nome: o histórico e os gráficos agrupam pelo nome.' },
    { k: 'grupo', rot: 'Grupo muscular ou capacidade física', tipo: 'texto', max: 60, lista: 'l-grupos' }, { k: 'seriesPlan', rot: 'Séries planejadas', tipo: 'int', ph: 'Ex.: 3' }, { k: 'repsPlan', rot: 'Repetições planejadas', tipo: 'texto', max: 20, ph: 'Ex.: 8–12' },
    { k: 'obs', rot: 'Observações técnicas', tipo: 'area', linhas: 3 }];
  return paginaForm({
    title: editando ? 'Editar exercício' : 'Novo exercício', voltar, nota: `${a.nome} · ${treino.nome}`, defs, valores: { ...base, seriesPlan: base?.seriesPlan ?? '' },
    layout: (n) => [n.nome, n.grupo, dupla(n.seriesPlan, n.repsPlan), n.obs],
    validar: (v) => (!v.nome ? ['nome', 'Informe o nome do exercício.'] : Number.isNaN(inteiro(v.seriesPlan, 1, 20)) ? ['seriesPlan', 'Use de 1 a 20.'] : null),
    salvar: async (v) => {
      const agora = agoraIso(), sp = inteiro(v.seriesPlan, 1, 20);
      if (editando) {
        const reg = { ...base, ...v, seriesPlan: sp, atualizadoEm: agora };
        await db.putMany([['treinoExercicios', reg], ...(fin ? [['treinos', { ...treino, correcoes: [...(treino.correcoes ?? []), { em: agora, ex: base.nome, acao: 'editou exercício', det: [base.nome !== v.nome && `nome: ${base.nome} → ${v.nome}`, (base.grupo ?? '') !== v.grupo && 'grupo', 'dados planejados'].filter(Boolean).join('; ') }], atualizadoEm: agora }]] : [])]);
        abertoId = reg.id;
      } else {
        const ordem = tudo.exs.filter((e) => e.treinoId === treino.id).length + 1, id = uid();
        const reg = { id, alunoId: a.id, treinoId: treino.id, ...v, seriesPlan: sp, repsPlan: v.repsPlan, planoTexto: '', ordem, status: 'pendente', prescricaoId: null, criadoEm: agora, atualizadoEm: agora };
        const sv = Array.from({ length: sp ?? 1 }, (_, i) => ['series', serieVazia(a.id, treino.id, id, i + 1)]);
        await db.putMany([['treinoExercicios', reg], ...sv, ...(fin ? [['treinos', { ...treino, correcoes: [...(treino.correcoes ?? []), { em: agora, ex: v.nome, acao: 'adicionou exercício' }], atualizadoEm: agora }]] : [])]);
        abertoId = id;
      }
      toast('Exercício salvo'); back(voltar);
    },
    depois: [h('datalist', { id: 'l-nomes' }, ...nomes.map((n) => h('option', { value: n }))), h('datalist', { id: 'l-grupos' }, ...grupos.map((n) => h('option', { value: n })))],
  }).pagina;
}

export function register() {
  const A = '/alunos/:id/treino';
  route(A, viewMain);
  route(`${A}/sessao/:tid`, viewSessao);
  route(`${A}/sessao/:tid/ex/novo`, viewFormEx);
  route(`${A}/sessao/:tid/ex/:eid`, viewFormEx);
  registry.addProfileTab({ id: 'treino', label: 'Treinamento', order: 5, path: (id) => rotaT(id) });
  registry.onAlunoDelete((id) => db.removePorAluno(['treinos', 'treinoExercicios', 'series'], id));
}
