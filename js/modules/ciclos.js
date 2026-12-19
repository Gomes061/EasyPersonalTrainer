/* Ciclos (macro › meso › micro), organização semanal, sessões e prescrição PLANEJADA.
   Nada aqui registra execução: sessoes/prescricoes terão seus ids referenciados pela etapa 4. */
import { db, uid } from '../core/db.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, norm, fmtData, confirmar, toast } from '../core/ui.js';
import { fmtNum, cheio, enc, acordeao, dado, inteiro, rotaAluno, buscarAluno, alunoAusente, registroAusente } from '../core/forms.js';
import { STATUS, OPC_STATUS, rotaP, hrefP, somar, difDias, duracao, periodo, atual, badgeSt, avisoVenc, filhos, ordC, ordN, subarvore, carregar, clonar, paginaForm, dupla, validarDatas } from './periodizacao.js';

const NOME = { macro: 'Macrociclo', meso: 'Mesociclo', micro: 'Microciclo' };
const FILHO = { macro: 'meso', meso: 'micro' };
const DIAS = ['Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado', 'Domingo'];
const METODOS = ['Tradicional', 'Bi-set', 'Drop-set', 'Rest-pause', 'Circuito', 'Isometria', 'Cluster'];
const recarregar = () => replace(location.hash.slice(1));
const agoraIso = () => new Date().toISOString();

const linhaAcao = (href, titulo, sub, ...extras) => h('div', { class: 'row' },
  h('a', { class: 'row-main', href, style: 'color:inherit;text-decoration:none;display:block' }, h('div', { class: 'row-title' }, titulo), sub && h('div', { class: 'row-sub' }, sub)), ...extras);
const botao = (ic, rot, fn) => h('button', { class: 'icon-btn', type: 'button', 'aria-label': rot, onclick: fn }, icon(ic, 20));

async function mover(store, lista, id, delta) {
  const i = lista.findIndex((x) => x.id === id), j = i + delta;
  if (i < 0 || j < 0 || j >= lista.length) return;
  const nova = [...lista];
  [nova[i], nova[j]] = [nova[j], nova[i]];
  await db.putMany(nova.map((x, k) => [store, { ...x, ordem: k + 1 }]));
  recarregar();
}

async function contexto(params) {
  const a = await buscarAluno(params.id);
  if (!a) return { erro: alunoAusente() };
  const d = await carregar(a.id, params.pid);
  if (!d) return { erro: registroAusente(rotaP(params.id)) };
  d.treinos = (await db.porIndice('treinos', 'alunoId', a.id)).filter((t) => t.status === 'finalizado'); // só leitura: realizações da etapa 4
  return { a, d };
}

/* ---------- Visão de um ciclo ---------- */
async function viewCiclo({ params }) {
  const { a, d, erro } = await contexto(params);
  if (erro) return erro;
  const c = d.ciclos.find((x) => x.id === params.cid);
  if (!c) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const pid = d.plano.id;
  const idCiclo = (x) => `/${enc(pid)}/ciclo/${enc(x.id)}`;

  const cadeia = []; for (let x = c; x; x = d.ciclos.find((y) => y.id === x.paiId)) cadeia.unshift(x);
  const trilha = h('p', { class: 'trilha' }, h('a', { href: hrefP(a.id, `/${enc(pid)}`) }, d.plano.nome), ...cadeia.flatMap((x) => [' › ', x === c ? x.nome : h('a', { href: hrefP(a.id, idCiclo(x)) }, x.nome)]));
  const voltar = c.paiId ? rotaP(a.id, idCiclo(d.ciclos.find((y) => y.id === c.paiId))) : rotaP(a.id, `/${enc(pid)}`);

  const mudar = async (status) => { await db.put('ciclos', { ...c, status, atualizadoEm: agoraIso() }); recarregar(); };
  const duplicar = async () => {
    const ok = await confirmar({ titulo: `Duplicar ${NOME[c.tipo].toLowerCase()}?`, mensagem: 'A cópia inclui os níveis abaixo, sessões e exercícios planejados, começa como “Planejado” e é posicionada logo após o período original.', rotulo: 'Duplicar' });
    if (!ok) return;
    const off = c.inicio && c.fim ? difDias(c.inicio, c.fim) + 1 : 0;
    const sub = subarvore(d.ciclos, c.id).map((x) => ({ ...x, inicio: x.inicio ? somar(x.inicio, off) : x.inicio, fim: x.fim ? somar(x.fim, off) : x.fim }));
    const pares = clonar(sub, d.sessoes, d.prescs, { planoId: pid, paiId: c.paiId ?? null, ajustar: (n) => ({ ...n, nome: `${n.nome} (cópia)`, ordem: (n.ordem ?? 0) + 1 }) });
    await db.putMany(pares);
    toast('Duplicado'); replace(rotaP(a.id, `/${enc(pid)}/ciclo/${enc(pares.find(([s, r]) => s === 'ciclos' && r.nome === `${c.nome} (cópia)` && r.paiId === (c.paiId ?? null))[1].id)}`), true);
  };
  const excluir = async () => {
    const sub = subarvore(d.ciclos, c.id), ids = new Set(sub.map((x) => x.id));
    const ses = d.sessoes.filter((s) => ids.has(s.cicloId)), sIds = new Set(ses.map((s) => s.id)), px = d.prescs.filter((x) => sIds.has(x.sessaoId));
    const ok = await confirmar({ titulo: `Excluir ${NOME[c.tipo].toLowerCase()}?`, mensagem: `“${c.nome}” será apagado junto com ${sub.length - 1} ciclo(s) abaixo, ${ses.length} sessão(ões) e ${px.length} exercício(s). Não pode ser desfeito.`, rotulo: 'Excluir', perigo: true });
    if (!ok) return;
    await db.removeMany([...sub.map((x) => ['ciclos', x.id]), ...ses.map((s) => ['sessoes', s.id]), ...px.map((x) => ['prescricoes', x.id])]);
    toast('Excluído'); back(voltar);
  };

  const dados = [['Objetivo', c.objetivo], ['Período', periodo(c)], ['Duração', duracao(c.inicio, c.fim)], ['Estratégia', c.estrategia], ['Frequência de treinamento', c.freq != null && `${c.freq} dia(s) por semana`], ['Observações', c.obs]]
    .filter(([, v]) => cheio(v)).map(([r, v]) => dado(r, h('div', { class: 'txt' }, String(v))));

  const corpo = [];
  if (c.tipo === 'micro') {
    corpo.push(blocoSemana(a, d, c), blocoSessoes(a, d, c));
  } else {
    const fs = filhos(d.ciclos, c.id), tf = FILHO[c.tipo];
    corpo.push(h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, `${NOME[tf]}s · ${fs.length}`), h('a', { href: hrefP(a.id, `/${enc(pid)}/novo/${tf}/${enc(c.id)}`) }, `Novo ${NOME[tf].toLowerCase()}`)),
      fs.length ? h('div', { class: 'grupo' }, ...fs.map((f) => h('a', { class: 'row', href: hrefP(a.id, idCiclo(f)) },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, f.nome), h('div', { class: 'row-sub' }, `${periodo(f)}${duracao(f.inicio, f.fim) ? ` · ${duracao(f.inicio, f.fim)}` : ''}${tf === 'micro' ? '' : ` · ${filhos(d.ciclos, f.id).length} microciclo(s)`}`)), badgeSt(f), h('span', { class: 'chev' }, icon('chevron', 20)))))
        : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, `Nenhum ${NOME[tf].toLowerCase()} ainda.`));
  }

  return {
    title: NOME[c.tipo], back: voltar, tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: hrefP(a.id, `${idCiclo(c)}/editar`), 'aria-label': 'Editar' }, icon('pencil', 22))],
    content: h('div', { class: 'page' }, trilha,
      h('div', { class: 'aluno-cab' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: 'white-space:normal' }, c.nome), h('div', { class: 'row-sub' }, NOME[c.tipo])), badgeSt(c), avisoVenc(c), atual(c) && h('span', { class: 'badge' }, 'Atual')),
      dados.length > 0 && h('div', { class: 'cartao' }, ...dados), ...corpo,
      h('div', { class: 'pilha', style: 'margin-top:12px' },
        c.status === 'planejado' && h('button', { class: 'btn block', type: 'button', onclick: () => mudar('andamento') }, 'Iniciar'),
        c.status === 'andamento' && h('button', { class: 'btn block', type: 'button', onclick: () => mudar('concluido') }, icon('check', 18), 'Marcar como concluído'),
        c.status === 'andamento' && h('button', { class: 'btn block', type: 'button', onclick: () => mudar('interrompido') }, 'Marcar como interrompido'),
        (c.status === 'concluido' || c.status === 'interrompido') && h('button', { class: 'btn block', type: 'button', onclick: () => mudar('andamento') }, 'Reabrir (em andamento)'),
        h('button', { class: 'btn block', type: 'button', onclick: duplicar }, icon('copy', 18), `Duplicar ${NOME[c.tipo].toLowerCase()}`),
        h('button', { class: 'btn block perigo', type: 'button', onclick: excluir }, `Excluir ${NOME[c.tipo].toLowerCase()}`))),
  };
}

/* ---------- Semana (dias ↔ sessões) ---------- */
function blocoSemana(a, d, micro) {
  const ses = d.sessoes.filter((s) => s.cicloId === micro.id);
  const dias = { ...(micro.dias ?? {}) };
  const resumo = h('p', { class: 'nota', style: 'margin:0 0 12px' });
  const conta = () => DIAS.filter((_, i) => dias[i]).length;
  const atualizar = () => { const n = conta(); resumo.textContent = `${n} dia(s) de treino${micro.freq != null && micro.freq !== n ? ` (frequência planejada: ${micro.freq})` : ''}.${ses.length ? '' : ' Cadastre as sessões abaixo para distribuí-las.'}`; };
  const salvar = async () => { const atualC = await db.get('ciclos', micro.id); await db.put('ciclos', { ...atualC, dias: { ...dias }, atualizadoEm: agoraIso() }); atualizar(); };

  const linhas = DIAS.map((nome, i) => {
    const sel = h('select', { id: `dia-${i}`, 'aria-label': nome }, h('option', { value: '' }, 'Descanso'), ...ses.map((s) => h('option', { value: s.id }, s.nome)));
    sel.value = dias[i] ?? '';
    sel.addEventListener('change', () => { dias[i] = sel.value; salvar().catch(() => toast('Não foi possível salvar a semana.', 'erro')); });
    return h('div', { class: 'semana-dia' }, h('label', { for: `dia-${i}` }, nome), h('div', { class: 'campo' }, sel));
  });

  const irmaos = filhos(d.ciclos, micro.paiId), pos = irmaos.findIndex((x) => x.id === micro.id), ant = pos > 0 ? irmaos[pos - 1] : null;
  const copiar = ant && h('button', { class: 'btn pequeno block', type: 'button', onclick: async () => {
    const sAnt = d.sessoes.filter((s) => s.cicloId === ant.id);
    let sem = 0;
    for (let i = 0; i < 7; i++) {
      const sid = ant.dias?.[i]; if (!sid) { dias[i] = ''; continue; }
      const nome = norm(sAnt.find((s) => s.id === sid)?.nome);
      const par = ses.find((s) => norm(s.nome) === nome);
      dias[i] = par?.id ?? ''; if (!par) sem++;
    }
    await salvar();
    toast(sem ? `Copiado. ${sem} dia(s) ficaram em descanso (sem sessão de mesmo nome).` : 'Distribuição copiada');
    recarregar();
  } }, icon('copy', 16), `Copiar distribuição de “${ant.nome}”`);

  atualizar();
  return h('section', null, h('h3', { class: 'sec' }, 'Organização da semana'), h('div', { class: 'cartao' }, resumo, ...linhas, copiar));
}

/* ---------- Sessões do microciclo ---------- */
function blocoSessoes(a, d, micro) {
  const ses = d.sessoes.filter((s) => s.cicloId === micro.id).sort(ordN);
  const duplicar = async (s) => {
    const novo = { ...s, id: uid(), nome: `${s.nome} (cópia)`, ordem: ses.length + 1, criadoEm: agoraIso(), atualizadoEm: agoraIso() };
    const px = d.prescs.filter((x) => x.sessaoId === s.id).map((x) => ['prescricoes', { ...x, id: uid(), sessaoId: novo.id, criadoEm: agoraIso(), atualizadoEm: agoraIso() }]);
    await db.putMany([['sessoes', novo], ...px]);
    toast('Sessão duplicada'); recarregar();
  };
  return h('section', null,
    h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, `Sessões · ${ses.length}`), h('a', { href: hrefP(a.id, `/${enc(d.plano.id)}/sessao/nova/${enc(micro.id)}`) }, 'Nova sessão')),
    ses.length ? h('div', { class: 'grupo' }, ...ses.map((s, i) => linhaAcao(hrefP(a.id, `/${enc(d.plano.id)}/sessao/${enc(s.id)}`), `${s.ordem ?? i + 1}. ${s.nome}`,
      [s.objetivo, s.grupos, `${d.prescs.filter((x) => x.sessaoId === s.id).length} exercício(s)`, (d.treinos ?? []).some((t) => t.sessaoId === s.id) && `✓ realizada ${(d.treinos).filter((t) => t.sessaoId === s.id).length}×`].filter(cheio).join(' · '),
      botao('up', 'Subir', () => mover('sessoes', ses, s.id, -1)), botao('down', 'Descer', () => mover('sessoes', ses, s.id, 1)), botao('copy', 'Duplicar sessão', () => duplicar(s)))))
      : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Exemplos: Treinamento A — Membros inferiores; B — Membros superiores; C — Corpo inteiro.'));
}

/* ---------- Formulário de ciclo ---------- */
const DEFS_CICLO = {
  macro: [{ k: 'nome', rot: 'Nome *', tipo: 'texto', max: 100 }, { k: 'objetivo', rot: 'Objetivo geral', tipo: 'area' }, { k: 'inicio', rot: 'Início', tipo: 'data' }, { k: 'fim', rot: 'Término', tipo: 'data' }, { k: 'obs', rot: 'Observações', tipo: 'area' }, { k: 'status', rot: 'Status', tipo: 'sel', opcoes: OPC_STATUS }],
  meso: [{ k: 'nome', rot: 'Nome ou identificação *', tipo: 'texto', max: 100 }, { k: 'objetivo', rot: 'Objetivo específico', tipo: 'area' }, { k: 'inicio', rot: 'Início', tipo: 'data' }, { k: 'fim', rot: 'Término', tipo: 'data' }, { k: 'estrategia', rot: 'Estratégia utilizada', tipo: 'area' }, { k: 'obs', rot: 'Observações', tipo: 'area' }, { k: 'status', rot: 'Status', tipo: 'sel', opcoes: OPC_STATUS }],
  micro: [{ k: 'nome', rot: 'Identificação da semana *', tipo: 'texto', max: 100 }, { k: 'objetivo', rot: 'Objetivo semanal', tipo: 'area' }, { k: 'inicio', rot: 'Início', tipo: 'data' }, { k: 'fim', rot: 'Término', tipo: 'data' }, { k: 'freq', rot: 'Frequência de treinamento (dias)', tipo: 'int', ph: 'Ex.: 4' }, { k: 'obs', rot: 'Observações', tipo: 'area' }, { k: 'status', rot: 'Status', tipo: 'sel', opcoes: OPC_STATUS }],
};

async function viewFormCiclo({ params }) {
  const { a, d, erro } = await contexto(params);
  if (erro) return erro;
  const editando = params.cid != null;
  const base = editando ? d.ciclos.find((x) => x.id === params.cid) : null;
  if (editando && !base) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const tipo = editando ? base.tipo : params.tipo;
  if (!DEFS_CICLO[tipo]) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const paiId = editando ? base.paiId ?? null : params.pai === 'raiz' ? null : params.pai;
  const pai = paiId ? d.ciclos.find((x) => x.id === paiId) : null;
  if (!editando && tipo !== 'macro' && (!pai || FILHO[pai.tipo] !== tipo)) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const irmaos = d.ciclos.filter((x) => x.tipo === tipo && (x.paiId ?? null) === paiId && x.id !== base?.id).sort(ordC);
  const ref = pai ?? d.plano; // período de referência para o aviso de datas fora do intervalo

  let ini = {};
  if (!editando) {
    const ultimo = irmaos.filter((x) => x.fim).at(-1);
    const inicio = ultimo ? somar(ultimo.fim, 1) : ref.inicio ?? '';
    ini = { nome: `${NOME[tipo]} ${irmaos.length + 1}`.replace('Microciclo', 'Semana'), inicio, fim: tipo === 'micro' && inicio ? somar(inicio, 6) : '', status: 'planejado', freq: tipo === 'micro' ? d.plano.freqSemanal ?? '' : '' };
  }
  const voltar = editando ? rotaP(a.id, `/${enc(d.plano.id)}/ciclo/${enc(base.id)}`) : pai ? rotaP(a.id, `/${enc(d.plano.id)}/ciclo/${enc(pai.id)}`) : rotaP(a.id, `/${enc(d.plano.id)}`);
  const f = paginaForm({
    title: `${editando ? 'Editar' : 'Novo'} ${NOME[tipo].toLowerCase()}`, voltar, nota: `${a.nome} · ${d.plano.nome}`,
    defs: DEFS_CICLO[tipo], valores: { ...ini, ...base },
    layout: (n) => DEFS_CICLO[tipo].map((x) => x.k).filter((k) => k !== 'fim').map((k) => (k === 'inicio' ? dupla(n.inicio, n.fim) : n[k])),
    validar: (v) => (!v.nome ? ['nome', 'Informe o nome.'] : validarDatas(v) ?? (Number.isNaN(inteiro(v.freq, 1, 7)) ? ['freq', 'Use de 1 a 7.'] : null)),
    salvar: async (v) => {
      if (ref.inicio && ref.fim && ((v.inicio && (v.inicio < ref.inicio || v.inicio > ref.fim)) || (v.fim && (v.fim < ref.inicio || v.fim > ref.fim)))) {
        const ok = await confirmar({ titulo: 'Datas fora do período', mensagem: `O período de “${pai ? pai.nome : d.plano.nome}” é ${periodo(ref)}. Salvar mesmo assim?`, rotulo: 'Salvar' });
        if (!ok) return 'cancelado';
      }
      const reg = { ...(base ?? {}), id: base?.id ?? uid(), alunoId: a.id, planoId: d.plano.id, tipo, paiId, ...v, ordem: base?.ordem ?? irmaos.length + 1, criadoEm: base?.criadoEm ?? agoraIso(), atualizadoEm: agoraIso() };
      if (tipo === 'micro') { reg.freq = inteiro(v.freq, 1, 7); reg.dias = base?.dias ?? {}; } else delete reg.freq;
      await db.put('ciclos', reg);
      toast('Salvo');
      if (editando) back(voltar); else replace(rotaP(a.id, `/${enc(d.plano.id)}/ciclo/${enc(reg.id)}`), true);
    },
  });
  if (tipo === 'micro') { // ao definir o início, sugere o término em 7 dias (editável)
    f.c.el.inicio.addEventListener('change', () => { if (f.c.el.inicio.value && !f.c.el.fim.value) f.c.el.fim.value = somar(f.c.el.inicio.value, 6); });
  }
  return f.pagina;
}

/* ---------- Sessão ---------- */
const resumoPresc = (x) => [`${x.series ?? '?'} × ${x.reps || '?'}`, x.intensidade, x.alvoTipo && x.alvoValor && `${x.alvoTipo} ${x.alvoValor}`, x.descanso && `desc. ${x.descanso}`, x.tempo && `tempo ${x.tempo}`, x.metodo].filter(cheio).join(' · ');

async function viewSessao({ params }) {
  const { a, d, erro } = await contexto(params);
  if (erro) return erro;
  const s = d.sessoes.find((x) => x.id === params.sid);
  if (!s) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const micro = d.ciclos.find((c) => c.id === s.cicloId), pid = d.plano.id;
  const irmas = d.sessoes.filter((x) => x.cicloId === s.cicloId).sort(ordN);
  const px = d.prescs.filter((x) => x.sessaoId === s.id).sort(ordN);
  const realiz = (d.treinos ?? []).filter((t) => t.sessaoId === s.id).sort((x, y) => y.data.localeCompare(x.data));
  const diasUsados = DIAS.filter((_, i) => micro?.dias?.[i] === s.id);
  const voltar = micro ? rotaP(a.id, `/${enc(pid)}/ciclo/${enc(micro.id)}`) : rotaP(a.id, `/${enc(pid)}`);

  const duplicar = async () => {
    const novo = { ...s, id: uid(), nome: `${s.nome} (cópia)`, ordem: irmas.length + 1, criadoEm: agoraIso(), atualizadoEm: agoraIso() };
    await db.putMany([['sessoes', novo], ...px.map((x) => ['prescricoes', { ...x, id: uid(), sessaoId: novo.id, criadoEm: agoraIso(), atualizadoEm: agoraIso() }])]);
    toast('Sessão duplicada'); replace(rotaP(a.id, `/${enc(pid)}/sessao/${enc(novo.id)}`), true);
  };
  const excluir = async () => {
    const ok = await confirmar({ titulo: 'Excluir sessão?', mensagem: `“${s.nome}” e seus ${px.length} exercício(s) planejados serão apagados.`, rotulo: 'Excluir', perigo: true });
    if (!ok) return;
    const ops = [['sessoes', s.id], ...px.map((x) => ['prescricoes', x.id])];
    await db.removeMany(ops);
    if (micro?.dias) { const dias = Object.fromEntries(Object.entries(micro.dias).map(([i, sid]) => [i, sid === s.id ? '' : sid])); await db.put('ciclos', { ...micro, dias, atualizadoEm: agoraIso() }); }
    toast('Sessão excluída'); back(voltar);
  };
  const dados = [['Objetivo', s.objetivo], ['Grupos musculares / capacidades', s.grupos], ['Observações', s.obs], ['Dias na semana', diasUsados.join(', ')]].filter(([, v]) => cheio(v)).map(([r, v]) => dado(r, h('div', { class: 'txt' }, String(v))));

  return {
    title: 'Sessão', back: voltar, tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: hrefP(a.id, `/${enc(pid)}/sessao/${enc(s.id)}/editar`), 'aria-label': 'Editar sessão' }, icon('pencil', 22))],
    content: h('div', { class: 'page' },
      h('p', { class: 'trilha' }, h('a', { href: hrefP(a.id, `/${enc(pid)}`) }, d.plano.nome), micro && [' › ', h('a', { href: hrefP(a.id, `/${enc(pid)}/ciclo/${enc(micro.id)}`) }, micro.nome)]),
      h('div', { class: 'aluno-cab' }, h('div', { class: 'row-main' }, h('div', { class: 'row-title', style: 'white-space:normal' }, s.nome), h('div', { class: 'row-sub' }, `Ordem de execução: ${s.ordem ?? '—'}`))),
      dados.length > 0 && h('div', { class: 'cartao' }, ...dados),
      h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, `Exercícios planejados · ${px.length}`), h('a', { href: hrefP(a.id, `/${enc(pid)}/sessao/${enc(s.id)}/ex/novo`) }, 'Adicionar')),
      px.length ? h('div', { class: 'grupo' }, ...px.map((x) => linhaAcao(hrefP(a.id, `/${enc(pid)}/sessao/${enc(s.id)}/ex/${enc(x.id)}`), `${x.ordem ?? ''}. ${x.exercicio}`, resumoPresc(x),
        botao('up', 'Subir', () => mover('prescricoes', px, x.id, -1)), botao('down', 'Descer', () => mover('prescricoes', px, x.id, 1)))))
        : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Nenhum exercício. Os parâmetros são o que foi PRESCRITO; o realizado é registrado na aba Treinamento.'),
      px.length > 0 && h('p', { class: 'nota' }, 'Valores planejados, não o que o aluno executou.'),
      h('h3', { class: 'sec' }, `Realizações · ${realiz.length}`),
      realiz.length ? h('div', { class: 'grupo' }, ...realiz.map((t) => h('a', { class: 'row', href: `#${rotaAluno(a.id, `/treino/detalhe/${enc(t.id)}`)}` }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, fmtData(t.data)), h('div', { class: 'row-sub' }, `${t.duracaoMin ? `${t.duracaoMin} min · ` : ''}registrada na aba Treinamento`)), h('span', { class: 'chev' }, icon('chevron', 20)))))
        : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Ainda não realizada. O status do planejamento só muda por decisão sua.'),
      h('div', { class: 'pilha' },
        h('button', { class: 'btn block', type: 'button', onclick: duplicar }, icon('copy', 18), 'Duplicar sessão'),
        h('button', { class: 'btn block perigo', type: 'button', onclick: excluir }, 'Excluir sessão'))),
  };
}

async function viewFormSessao({ params }) {
  const { a, d, erro } = await contexto(params);
  if (erro) return erro;
  const editando = params.sid != null;
  const base = editando ? d.sessoes.find((x) => x.id === params.sid) : null;
  const micro = d.ciclos.find((c) => c.id === (editando ? base?.cicloId : params.mid) && c.tipo === 'micro');
  if (!micro || (editando && !base)) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const n = d.sessoes.filter((s) => s.cicloId === micro.id).length;
  const voltar = editando ? rotaP(a.id, `/${enc(d.plano.id)}/sessao/${enc(base.id)}`) : rotaP(a.id, `/${enc(d.plano.id)}/ciclo/${enc(micro.id)}`);
  const defs = [{ k: 'nome', rot: 'Nome da sessão *', tipo: 'texto', max: 100, ph: 'Ex.: Treinamento A — Membros inferiores' }, { k: 'objetivo', rot: 'Objetivo', tipo: 'area' },
    { k: 'grupos', rot: 'Grupos musculares ou capacidades físicas', tipo: 'area' }, { k: 'obs', rot: 'Observações', tipo: 'area' }, { k: 'ordem', rot: 'Ordem de execução', tipo: 'int', ph: 'Ex.: 1' }];
  return paginaForm({
    title: editando ? 'Editar sessão' : 'Nova sessão', voltar, nota: `${a.nome} · ${micro.nome}`, defs, valores: { ordem: n + 1, ...base },
    validar: (v) => (!v.nome ? ['nome', 'Informe o nome da sessão.'] : !Number.isInteger(inteiro(v.ordem, 1, 99)) ? ['ordem', 'Use um número de 1 a 99.'] : null),
    salvar: async (v) => {
      const reg = { ...(base ?? {}), id: base?.id ?? uid(), alunoId: a.id, planoId: d.plano.id, cicloId: micro.id, ...v, ordem: inteiro(v.ordem, 1, 99), criadoEm: base?.criadoEm ?? agoraIso(), atualizadoEm: agoraIso() };
      await db.put('sessoes', reg);
      toast('Sessão salva');
      if (editando) back(voltar); else replace(rotaP(a.id, `/${enc(d.plano.id)}/sessao/${enc(reg.id)}`), true);
    },
  }).pagina;
}

/* ---------- Exercício planejado ---------- */
async function viewFormPresc({ params }) {
  const { a, d, erro } = await contexto(params);
  if (erro) return erro;
  const s = d.sessoes.find((x) => x.id === params.sid);
  const editando = params.xid != null;
  const base = editando ? d.prescs.find((x) => x.id === params.xid && x.sessaoId === params.sid) : null;
  if (!s || (editando && !base)) return registroAusente(rotaP(a.id, `/${enc(params.pid)}`));
  const todos = await db.porIndice('prescricoes', 'alunoId', a.id);
  const usados = [...new Set(todos.map((x) => x.exercicio))].sort();
  const n = d.prescs.filter((x) => x.sessaoId === s.id).length;
  const voltar = rotaP(a.id, `/${enc(d.plano.id)}/sessao/${enc(s.id)}`);
  const defs = [
    { k: 'exercicio', rot: 'Exercício *', tipo: 'texto', max: 100, lista: 'lista-ex' }, { k: 'series', rot: 'Séries planejadas', tipo: 'int', ph: 'Ex.: 3' }, { k: 'reps', rot: 'Faixa de repetições', tipo: 'texto', max: 20, ph: 'Ex.: 8–12' },
    { k: 'intensidade', rot: 'Intensidade planejada', tipo: 'texto', max: 60, ph: 'Ex.: 70% de 1RM, moderada…' },
    { k: 'alvoTipo', rot: 'Alvo', tipo: 'sel', opcoes: ['RPE', 'RIR'], vazio: '—' }, { k: 'alvoValor', rot: 'Valor alvo', tipo: 'texto', max: 10, ph: 'Ex.: 8 ou 7–8' },
    { k: 'descanso', rot: 'Intervalo de descanso', tipo: 'texto', max: 30, ph: 'Ex.: 90 s' }, { k: 'tempo', rot: 'Tempo de execução', tipo: 'texto', max: 30, ph: 'Quando aplicável' },
    { k: 'metodo', rot: 'Método de treinamento', tipo: 'texto', max: 60, lista: 'lista-met' }, { k: 'obs', rot: 'Observações técnicas', tipo: 'area', linhas: 3 }];
  const f = paginaForm({
    title: editando ? 'Editar exercício' : 'Novo exercício', voltar, nota: `${a.nome} · ${s.nome} · valores PLANEJADOS`, defs, valores: base ?? {},
    layout: (m) => [m.exercicio, dupla(m.series, m.reps), m.intensidade, dupla(m.alvoTipo, m.alvoValor), dupla(m.descanso, m.tempo), m.metodo, m.obs],
    validar: (v) => (!v.exercicio ? ['exercicio', 'Informe o exercício.'] : Number.isNaN(inteiro(v.series, 1, 99)) ? ['series', 'Use de 1 a 99.'] : v.alvoValor && !v.alvoTipo ? ['alvoTipo', 'Escolha RPE ou RIR.'] : null),
    salvar: async (v) => {
      const reg = { ...(base ?? {}), id: base?.id ?? uid(), alunoId: a.id, planoId: d.plano.id, sessaoId: s.id, ...v, series: inteiro(v.series, 1, 99), ordem: base?.ordem ?? n + 1, criadoEm: base?.criadoEm ?? agoraIso(), atualizadoEm: agoraIso() };
      await db.put('prescricoes', reg);
      toast('Exercício salvo'); back(voltar);
    },
    depois: [h('datalist', { id: 'lista-ex' }, ...usados.map((x) => h('option', { value: x }))), h('datalist', { id: 'lista-met' }, ...METODOS.map((x) => h('option', { value: x }))),
      editando && h('button', { class: 'btn block perigo', type: 'button', style: 'margin-top:16px', onclick: async () => {
        const ok = await confirmar({ titulo: 'Excluir exercício?', mensagem: base.exercicio, rotulo: 'Excluir', perigo: true });
        if (!ok) return; await db.remove('prescricoes', base.id); toast('Exercício excluído'); back(voltar);
      } }, 'Excluir exercício')],
  });
  return f.pagina;
}

export function register() {
  const A = '/alunos/:id/periodizacao/:pid';
  route(`${A}/novo/:tipo/:pai`, viewFormCiclo);
  route(`${A}/ciclo/:cid`, viewCiclo);
  route(`${A}/ciclo/:cid/editar`, viewFormCiclo);
  route(`${A}/sessao/nova/:mid`, viewFormSessao);
  route(`${A}/sessao/:sid`, viewSessao);
  route(`${A}/sessao/:sid/editar`, viewFormSessao);
  route(`${A}/sessao/:sid/ex/novo`, viewFormPresc);
  route(`${A}/sessao/:sid/ex/:xid`, viewFormPresc);
}
