/* Gestão financeira: receitas (cobranças com pagamentos), despesas, painel mensal e histórico por aluno.
   Regras: faturado = valor líquido das cobranças com vencimento no mês; recebido = SOMENTE pagamentos efetivamente
   registrados (por data do pagamento); pendente = saldo em aberto; lucro estimado = recebido − despesas. */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, hojeISO, fmtData, confirmar, toast, digitos } from '../core/ui.js';
import { linkWhats } from './alunos.js';
import { campo, numero, fmtNum, emTexto, cheio, enc, dado, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente, inteiro } from '../core/forms.js';
import { paginaForm, dupla } from './periodizacao.js';
import { grafico } from './evolucao.js';

/* ---------- Constantes e cálculos (exportados para relatórios) ---------- */
export const FORMAS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', transferencia: 'Transferência' };
export const SERVICOS = { presencial: 'Personal presencial', online: 'Consultoria online' };
export const TIPOS_COB = { mensalidade: 'Mensalidade', pacote: 'Pacote', avulso: 'Aula avulsa', outro: 'Outro' };
export const CAT_DESP = ['Aluguel / espaço', 'Equipamentos', 'Material', 'Transporte', 'Marketing', 'Cursos e formação', 'Impostos e taxas', 'Software e assinaturas', 'Outros'];
export const STATUS_FIN = { pago: 'Pago', pendente: 'Pendente', atrasado: 'Atrasado', parcial: 'Parcial' };
const CLASSE_ST = { pago: 'st-concluido', pendente: 'st-planejado', atrasado: 'venc', parcial: 'st-interrompido' };

export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const moeda = (n) => (n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const liquido = (r) => r2(Math.max(0, (r.valor ?? 0) - (r.desconto ?? 0)));
export const pago = (r) => r2((r.pagamentos ?? []).reduce((t, p) => t + p.valor, 0));
export const saldo = (r) => r2(Math.max(0, liquido(r) - pago(r)));
export function statusDe(r, hoje = hojeISO()) {
  const p = pago(r);
  if (saldo(r) <= 0 && (p > 0 || liquido(r) === 0)) return 'pago';
  if (p > 0) return 'parcial';
  return r.vencimento < hoje ? 'atrasado' : 'pendente';
}
export const emAtraso = (r, hoje = hojeISO()) => saldo(r) > 0 && r.vencimento < hoje;
export const antecipado = (r) => (r.pagamentos ?? []).some((p) => p.data < r.vencimento);
export const mesDe = (iso) => String(iso ?? '').slice(0, 7);
export const addMes = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export function addMesISO(iso, n) { // mantém o dia; ajusta para o último dia do mês quando não existe
  const [y, m, dia] = iso.split('-').map(Number), alvo = addMes(`${y}-${String(m).padStart(2, '0')}`, n), [ya, ma] = alvo.split('-').map(Number);
  return `${alvo}-${String(Math.min(dia, new Date(ya, ma, 0).getDate())).padStart(2, '0')}`;
}
export const nomeMes = (ym) => { const [y, m] = ym.split('-').map(Number); const t = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return t.charAt(0).toUpperCase() + t.slice(1); };
export const mesCurto = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const soma = (l) => r2(l.reduce((t, x) => t + x, 0));

export const receitas = (lan) => lan.filter((l) => l.tipo === 'receita');
export const despesas = (lan) => lan.filter((l) => l.tipo === 'despesa');
export const pagamentosDe = (lan) => receitas(lan).flatMap((r) => (r.pagamentos ?? []).map((p) => ({ ...p, r })));

// Resumo de um intervalo de datas [de, ate] (ISO, inclusive; '' = sem limite).
export function resumo(lan, de, ate, hoje = hojeISO()) {
  const dentro = (d) => (!de || d >= de) && (!ate || d <= ate);
  const rs = receitas(lan).filter((r) => dentro(r.vencimento)), ps = pagamentosDe(lan).filter((p) => dentro(p.data)), ds = despesas(lan).filter((d) => dentro(d.data));
  const porServ = (s) => ({ fat: soma(rs.filter((r) => r.servico === s).map(liquido)), rec: soma(ps.filter((p) => p.r.servico === s).map((p) => p.valor)) });
  const recebido = soma(ps.map((p) => p.valor)), desp = soma(ds.map((d) => d.valor));
  return {
    faturado: soma(rs.map(liquido)), recebido, pendente: soma(rs.map(saldo)), atrasado: soma(rs.filter((r) => emAtraso(r, hoje)).map(saldo)),
    nAtrasadas: rs.filter((r) => emAtraso(r, hoje)).length, despesas: desp, lucro: r2(recebido - desp), presencial: porServ('presencial'), online: porServ('online'), rs, ps, ds,
  };
}
const mesIni = (ym) => `${ym}-01`, mesFim = (ym) => `${ym}-31`;
export const resumoMes = (lan, ym) => resumo(lan, mesIni(ym), mesFim(ym));

/* ---------- Pequenos componentes ---------- */
export const badgeFin = (r) => { const st = statusDe(r); return h('span', { class: `badge ${CLASSE_ST[st]}` }, st === 'parcial' && emAtraso(r) ? 'Parcial · atrasado' : STATUS_FIN[st]); };
function barras(linhas) { // barras horizontais simples (valor absoluto; negativos em vermelho)
  const mx = Math.max(...linhas.map((l) => Math.abs(l.val)), 1);
  return h('div', { class: 'hbars' }, ...linhas.map((l) => h('div', { class: 'hbar' }, h('span', { class: 'rot' }, l.rot),
    h('span', { class: 'hb-trilho' }, h('i', { class: l.val < 0 ? 'neg' : l.cls ?? '', style: `width:${Math.round((Math.abs(l.val) / mx) * 100)}%` })), h('span', { class: 'val' }, l.txt ?? moeda(l.val)))));
}
const metrica = (rot, val, cls = '', sub = '') => h('div', { class: `metrica ${cls}` }, h('div', { class: 'rot' }, rot), h('div', { class: 'num' }, val), sub && h('div', { class: 'sub' }, sub));
const nomeAluno = (m, id) => m.get(id) ?? 'Aluno removido';
const carregar = async () => { const [lan, al] = await Promise.all([db.getAll('financeiro'), db.getAll('alunos')]); return { lan, nomes: new Map(al.map((a) => [a.id, a.nome])), alunos: al.sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR', { sensitivity: 'base' })) }; };
const rotaF = (fim = '') => `/financeiro${fim}`;
const agora = () => new Date().toISOString();

function linhaReceita(r, nomes, extra) {
  return h('a', { class: 'row', href: `#${rotaF(`/receita/${enc(r.id)}`)}` },
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, r.descricao), h('div', { class: 'row-sub' }, `${nomeAluno(nomes, r.alunoId)} · vence ${fmtData(r.vencimento)} · ${SERVICOS[r.servico]}${extra ?? ''}`)),
    h('div', { class: 'dir' }, h('div', { class: 'num-l' }, moeda(liquido(r))), badgeFin(r)));
}
const linhaDespesa = (d) => h('a', { class: 'row', href: `#${rotaF(`/despesa/${enc(d.id)}`)}` },
  h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, d.descricao), h('div', { class: 'row-sub' }, `${d.categoria} · ${fmtData(d.data)}${d.forma ? ` · ${FORMAS[d.forma]}` : ''}`)), h('div', { class: 'dir' }, h('div', { class: 'num-l neg-t' }, `− ${moeda(d.valor)}`)));

/* ---------- Painel ---------- */
let mesSel = null, filtroSt = 'todos';
async function viewPainel() {
  const { lan, nomes } = await carregar(), hoje = hojeISO(), mes = mesSel ?? mesDe(hoje), ant = addMes(mes, -1);
  const R = resumoMes(lan, mes), A = resumoMes(lan, ant), ano = mes.slice(0, 4);
  const trocar = (n) => { mesSel = addMes(mes, n); replace(location.hash.slice(1)); };
  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`), serie = meses.map((m) => resumoMes(lan, m));
  const todosAtr = receitas(lan).filter((r) => emAtraso(r, hoje)), vazio = lan.length === 0;
  const sel = h('select', { id: 'f-status', 'aria-label': 'Filtrar cobranças' }, ...[['todos', 'Todas as cobranças'], ['pendente', 'Pendentes'], ['atrasado', 'Atrasadas'], ['parcial', 'Parcialmente pagas'], ['pago', 'Pagas']].map(([v, r]) => h('option', { value: v }, r)));
  sel.value = filtroSt; sel.addEventListener('change', () => { filtroSt = sel.value; desenharLista(); });
  const lista = h('div');
  const desenharLista = () => {
    const rs = R.rs.filter((r) => filtroSt === 'todos' || statusDe(r, hoje) === filtroSt).sort((x, y) => x.vencimento.localeCompare(y.vencimento));
    lista.replaceChildren(rs.length ? h('div', { class: 'grupo' }, ...rs.map((r) => linhaReceita(r, nomes))) : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Nenhuma cobrança com esse filtro neste mês.'));
  };
  desenharLista();
  const dif = (a, b) => { const d = r2(a - b); return d === 0 ? 'igual' : `${d > 0 ? '+' : '−'} ${moeda(Math.abs(d))}`; };
  return {
    title: 'Financeiro', tab: 'financeiro',
    content: h('div', { class: 'page' },
      h('div', { class: 'mes-nav' }, h('button', { class: 'btn', type: 'button', 'aria-label': 'Mês anterior', onclick: () => trocar(-1) }, '‹'), h('div', { class: 'mes-nome' }, nomeMes(mes)), h('button', { class: 'btn', type: 'button', 'aria-label': 'Próximo mês', onclick: () => trocar(1) }, '›')),
      todosAtr.length > 0 && h('div', { class: 'cartao aviso' }, h('p', null, `${todosAtr.length} cobrança(s) atrasada(s): ${moeda(soma(todosAtr.map(saldo)))} em aberto (todos os meses).`), h('button', { class: 'btn pequeno', type: 'button', onclick: () => { filtroSt = 'atrasado'; sel.value = 'atrasado'; desenharLista(); lista.scrollIntoView({ behavior: 'smooth' }); } }, 'Ver atrasadas deste mês')),
      h('div', { class: 'metricas' },
        metrica('Faturamento do mês', moeda(R.faturado), '', 'cobranças com vencimento no mês'), metrica('Total recebido', moeda(R.recebido), 'ok', 'pagamentos efetivos no mês'),
        metrica('Pendente', moeda(R.pendente), R.atrasado > 0 ? 'alerta' : '', R.atrasado > 0 ? `${moeda(R.atrasado)} atrasado` : 'a receber'), metrica('Despesas', moeda(R.despesas), '', 'lançadas no mês'),
        metrica('Lucro líquido estimado', moeda(R.lucro), R.lucro < 0 ? 'neg' : 'ok', 'recebido − despesas')),
      h('p', { class: 'nota', style: 'margin-top:-4px' }, 'Faturamento é o que foi cobrado; lucro considera só o que foi efetivamente recebido, menos as despesas. É uma estimativa gerencial, sem impostos.'),
      h('div', { class: 'barra tres' }, h('a', { class: 'btn primary', href: `#${rotaF('/receita/nova')}` }, icon('plus', 18), 'Receita'), h('a', { class: 'btn', href: `#${rotaF('/despesa/nova')}` }, icon('plus', 18), 'Despesa'), h('a', { class: 'btn', href: '#/relatorios' }, icon('file', 18), 'Relatórios')),
      vazio && h('div', { class: 'cartao vazio-card' }, h('p', null, 'Nenhum lançamento ainda. Cadastre uma receita de um aluno ou uma despesa.')),
      h('h3', { class: 'sec' }, `${nomeMes(mes)} × ${nomeMes(ant)}`),
      h('div', { class: 'cartao' }, h('div', { class: 'leg-graf' }, h('span', null, h('i', null), nomeMes(mes)), h('span', null, h('i', { class: 'v' }), nomeMes(ant))),
        ...[['Faturado', R.faturado, A.faturado], ['Recebido', R.recebido, A.recebido], ['Despesas', R.despesas, A.despesas], ['Lucro estimado', R.lucro, A.lucro]].map(([r, a, b]) => h('div', { class: 'cmp' }, h('div', { class: 'cmp-t' }, h('b', null, r), h('span', null, `${moeda(a)} (${dif(a, b)})`)), barras([{ rot: mesCurto(mes), val: a, txt: moeda(a) }, { rot: mesCurto(ant), val: b, txt: moeda(b), cls: 'v' }])))),
      h('h3', { class: 'sec' }, `Recebido em ${ano}, mês a mês`),
      h('div', { class: 'cartao' }, serie.some((s) => s.recebido > 0) ? [grafico(meses.map(mesCurto), [{ cls: '1', vals: serie.map((s) => s.recebido) }], 'barra', `Recebido por mês em ${ano}`), h('p', { class: 'nota', style: 'margin:0' }, `Total do ano: ${moeda(soma(serie.map((s) => s.recebido)))} recebidos · ${moeda(soma(serie.map((s) => s.despesas)))} em despesas.`)] : h('div', { class: 'insuf' }, `Sem pagamentos recebidos em ${ano}.`)),
      h('h3', { class: 'sec' }, 'Por tipo de atendimento'),
      h('div', { class: 'cartao' }, R.faturado > 0 || R.recebido > 0 ? [h('div', { class: 'cmp-t' }, h('b', null, 'Recebido no mês')), barras([{ rot: 'Presencial', val: R.presencial.rec }, { rot: 'Online', val: R.online.rec, cls: 'v' }]), h('div', { class: 'cmp-t', style: 'margin-top:12px' }, h('b', null, 'Faturado no mês')), barras([{ rot: 'Presencial', val: R.presencial.fat }, { rot: 'Online', val: R.online.fat, cls: 'v' }])] : h('div', { class: 'insuf' }, 'Sem movimentação neste mês.')),
      h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, 'Cobranças do mês'), sel), lista,
      R.ps.length > 0 && h('div', null, h('h3', { class: 'sec' }, 'Pagamentos recebidos no mês'), h('div', { class: 'grupo' }, ...R.ps.sort((x, y) => y.data.localeCompare(x.data)).map((p) => h('a', { class: 'row', href: `#${rotaF(`/receita/${enc(p.r.id)}`)}` },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, nomeAluno(nomes, p.r.alunoId)), h('div', { class: 'row-sub' }, `${fmtData(p.data)} · ${FORMAS[p.forma]} · ${p.r.descricao}`)), h('div', { class: 'dir' }, h('div', { class: 'num-l ok-t' }, moeda(p.valor))))))),
      R.ds.length > 0 && h('div', null, h('h3', { class: 'sec' }, 'Despesas do mês'), h('div', { class: 'grupo' }, ...R.ds.sort((x, y) => y.data.localeCompare(x.data)).map(linhaDespesa)))),
  };
}

/* ---------- Receita: formulário ---------- */
async function viewFormReceita({ params }) {
  const editando = params.id != null;
  const { lan, alunos } = await carregar();
  const base = editando ? lan.find((l) => l.id === params.id && l.tipo === 'receita') : null;
  if (editando && !base) return registroAusente(rotaF());
  if (!editando && !alunos.length) return registroAusente(rotaF());
  const aid = base?.alunoId ?? params.aid ?? '', voltar = editando ? rotaF(`/receita/${enc(base.id)}`) : params.aid ? rotaAluno(params.aid, '/financeiro') : rotaF();
  const defs = [
    { k: 'alunoId', rot: 'Aluno *', tipo: 'sel', opcoes: alunos.map((a) => [a.id, a.nome]), vazio: 'Selecione…' },
    { k: 'descricao', rot: 'Descrição *', tipo: 'texto', max: 100, ph: 'Ex.: Mensalidade dezembro' },
    { k: 'categoria', rot: 'Tipo de cobrança', tipo: 'sel', opcoes: Object.entries(TIPOS_COB) }, { k: 'servico', rot: 'Atendimento', tipo: 'sel', opcoes: Object.entries(SERVICOS) },
    { k: 'valor', rot: 'Valor (R$) *', tipo: 'num', ph: '0,00' }, { k: 'desconto', rot: 'Desconto (R$)', tipo: 'num', ph: '0,00' },
    { k: 'vencimento', rot: 'Vencimento *', tipo: 'data' }, { k: 'aulas', rot: 'Aulas incluídas (pacote)', tipo: 'int', ph: 'Opcional', dica: 'Para pacotes de aulas: o saldo aparece na aba Financeiro do aluno.' },
    ...(editando ? [] : [{ k: 'parcelas', rot: 'Repetir por quantos meses', tipo: 'int', ph: '1', dica: 'Para mensalidades: cria uma cobrança por mês, com vencimentos mensais.' }]),
    { k: 'obs', rot: 'Observações', tipo: 'area' }];
  const { pagina } = paginaForm({
    title: editando ? 'Editar receita' : 'Nova receita', voltar, defs,
    valores: { alunoId: aid, descricao: base?.descricao ?? '', categoria: base?.categoria ?? 'mensalidade', servico: base?.servico ?? 'presencial', valor: emTexto(base?.valor), desconto: emTexto(base?.desconto), vencimento: base?.vencimento ?? hojeISO(), aulas: base?.aulas ? String(base.aulas) : '', parcelas: '1', obs: base?.obs ?? '' },
    layout: (n) => [n.alunoId, n.descricao, dupla(n.categoria, n.servico), dupla(n.valor, n.desconto), n.vencimento, n.aulas, n.parcelas, n.obs],
    validar: (v) => {
      const val = numero(v.valor), des = numero(v.desconto), par = v.parcelas === undefined ? 1 : inteiro(v.parcelas || '1', 1, 24);
      if (!v.alunoId) return ['alunoId', 'Selecione o aluno.'];
      if (!v.descricao) return ['descricao', 'Informe a descrição.'];
      if (val == null || Number.isNaN(val) || val <= 0 || val > 1e7) return ['valor', 'Informe um valor maior que zero.'];
      if (Number.isNaN(des) || (des ?? 0) < 0 || (des ?? 0) > val) return ['desconto', 'O desconto deve ficar entre zero e o valor.'];
      if (!dataOk(v.vencimento)) return ['vencimento', 'Informe uma data válida.'];
      if (Number.isNaN(par)) return ['parcelas', 'Use de 1 a 24.'];
      if (Number.isNaN(inteiro(v.aulas, 1, 500))) return ['aulas', 'Use de 1 a 500 aulas.'];
      if (base && r2(val - (des ?? 0)) < pago(base)) return ['valor', `O valor líquido não pode ser menor que o já recebido (${moeda(pago(base))}).`];
      return null;
    },
    salvar: async (v) => {
      const val = numero(v.valor), des = numero(v.desconto) ?? 0, n = v.parcelas === undefined ? 1 : inteiro(v.parcelas || '1', 1, 24) ?? 1;
      const comum = { alunoId: v.alunoId, tipo: 'receita', categoria: v.categoria, servico: v.servico, valor: val, desconto: des, aulas: inteiro(v.aulas, 1, 500), obs: v.obs };
      if (editando) {
        await db.put('financeiro', { ...base, ...comum, descricao: v.descricao, vencimento: v.vencimento, atualizadoEm: agora() });
        toast('Receita salva'); back(voltar); return;
      }
      const grupoId = n > 1 ? uid() : null, regs = Array.from({ length: n }, (_, i) => ({ ...comum, id: uid(), descricao: n > 1 ? `${v.descricao} (${i + 1}/${n})` : v.descricao, vencimento: addMesISO(v.vencimento, i), pagamentos: [], grupoId, criadoEm: agora(), atualizadoEm: agora() }));
      await db.putMany(regs.map((r) => ['financeiro', r]));
      toast(n > 1 ? `${n} cobranças criadas` : 'Receita criada');
      if (n === 1) replace(rotaF(`/receita/${enc(regs[0].id)}`), true); else back(voltar);
    },
  });
  return pagina;
}

/* ---------- Receita: detalhe e pagamentos ---------- */
async function viewReceita({ params }) {
  const r = await db.get('financeiro', params.id);
  if (!r || r.tipo !== 'receita') return registroAusente(rotaF());
  const a = await buscarAluno(r.alunoId), st = statusDe(r), pg = (r.pagamentos ?? []).slice().sort((x, y) => y.data.localeCompare(x.data));
  const excluirPag = async (p) => {
    if (!(await confirmar({ titulo: 'Excluir pagamento?', mensagem: `${moeda(p.valor)} em ${fmtData(p.data)} (${FORMAS[p.forma]}). O valor voltará a ficar em aberto.`, rotulo: 'Excluir', perigo: true }))) return;
    await db.put('financeiro', { ...r, pagamentos: r.pagamentos.filter((x) => x.id !== p.id), atualizadoEm: agora() }); toast('Pagamento excluído'); replace(location.hash.slice(1));
  };
  const excluir = async () => {
    if (!(await confirmar({ titulo: 'Excluir receita?', mensagem: `“${r.descricao}”${pg.length ? ` e ${pg.length} pagamento(s) registrado(s)` : ''} serão apagados definitivamente.`, rotulo: 'Excluir', perigo: true }))) return;
    await db.remove('financeiro', r.id); toast('Receita excluída'); replace(a ? rotaAluno(a.id, '/financeiro') : rotaF(), true);
  };
  return {
    title: 'Receita', back: a ? rotaAluno(a.id, '/financeiro') : rotaF(), tab: 'financeiro',
    content: h('div', { class: 'page' },
      h('div', { class: 'cartao' }, h('div', { class: 'row-title', style: 'white-space:normal' }, r.descricao), h('div', { class: 'row-sub' }, a ? h('a', { href: `#${rotaAluno(a.id, '/financeiro')}` }, a.nome) : 'Aluno removido'),
        h('div', { style: 'margin:8px 0' }, badgeFin(r), antecipado(r) && h('span', { class: 'badge st-andamento', style: 'margin-left:6px' }, 'Pago antecipadamente')),
        dado('Atendimento', SERVICOS[r.servico]), dado('Tipo', TIPOS_COB[r.categoria]), dado('Vencimento', fmtData(r.vencimento)), dado('Valor', moeda(r.valor)), r.desconto > 0 && dado('Desconto', `− ${moeda(r.desconto)}`),
        dado('Valor líquido', moeda(liquido(r))), dado('Recebido', moeda(pago(r))), dado('Em aberto', moeda(saldo(r))), r.obs && dado('Observações', r.obs)),
      saldo(r) > 0 && h('a', { class: 'btn primary block grande', href: `#${rotaF(`/receita/${enc(r.id)}/pagar`)}` }, icon('plus', 20), `Registrar pagamento`),
      saldo(r) > 0 && a && digitos(a.telefone).length >= 10 && h('a', { class: 'btn block', href: `${linkWhats(a.telefone)}?text=${encodeURIComponent(`Olá, ${a.nome.split(' ')[0]}! Tudo bem? Passando para lembrar do pagamento “${r.descricao}”, no valor de ${moeda(saldo(r))}, ${r.vencimento < hojeISO() ? 'que venceu' : 'com vencimento'} em ${fmtData(r.vencimento)}. Qualquer dúvida, estou à disposição!`)}`, target: '_blank', rel: 'noopener' }, icon('chat', 18), 'Cobrar pelo WhatsApp'),
      saldo(r) > 0 && a && digitos(a.telefone).length >= 10 && h('p', { class: 'nota', style: 'margin:-6px 0 8px' }, 'Abre o WhatsApp com a mensagem pronta; você decide se envia. O app não envia nada sozinho.'),
      h('h3', { class: 'sec' }, `Pagamentos · ${pg.length}`),
      pg.length ? h('div', { class: 'grupo' }, ...pg.map((p) => h('div', { class: 'row' }, h('a', { class: 'row-main', href: `#${rotaF(`/receita/${enc(r.id)}/pagamento/${enc(p.id)}`)}`, style: 'text-decoration:none;color:inherit' },
        h('div', { class: 'row-title' }, moeda(p.valor)), h('div', { class: 'row-sub' }, `${fmtData(p.data)} · ${FORMAS[p.forma]}${p.data < r.vencimento ? ' · antecipado' : ''}${p.obs ? ` · ${p.obs}` : ''}`)),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Excluir pagamento', onclick: () => excluirPag(p) }, icon('trash', 20))))) : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, st === 'atrasado' ? 'Nenhum pagamento recebido; cobrança atrasada.' : 'Nenhum pagamento registrado.'),
      h('div', { class: 'pilha' }, h('a', { class: 'btn block', href: `#${rotaF(`/receita/${enc(r.id)}/editar`)}` }, icon('pencil', 18), 'Editar receita'), h('button', { class: 'btn block perigo', type: 'button', onclick: excluir }, 'Excluir receita'))),
  };
}

async function viewPagamento({ params }) {
  const r = await db.get('financeiro', params.id);
  if (!r || r.tipo !== 'receita') return registroAusente(rotaF());
  const base = params.pid ? (r.pagamentos ?? []).find((p) => p.id === params.pid) : null;
  if (params.pid && !base) return registroAusente(rotaF(`/receita/${enc(r.id)}`));
  const voltar = rotaF(`/receita/${enc(r.id)}`), limite = r2(saldo(r) + (base?.valor ?? 0));
  const defs = [{ k: 'data', rot: 'Data do pagamento *', tipo: 'data' }, { k: 'valor', rot: 'Valor recebido (R$) *', tipo: 'num', dica: `Em aberto: ${moeda(limite)}. Para pagamento parcial, informe um valor menor.` },
    { k: 'forma', rot: 'Forma de pagamento', tipo: 'sel', opcoes: Object.entries(FORMAS) }, { k: 'obs', rot: 'Observação', tipo: 'texto', max: 100 }];
  return paginaForm({
    title: base ? 'Editar pagamento' : 'Registrar pagamento', voltar, nota: `${r.descricao} · líquido ${moeda(liquido(r))}`, defs,
    valores: { data: base?.data ?? hojeISO(), valor: emTexto(base?.valor ?? limite), forma: base?.forma ?? 'pix', obs: base?.obs ?? '' },
    layout: (n) => [n.data, n.valor, n.forma, n.obs],
    validar: (v) => { const val = numero(v.valor); if (!dataOk(v.data)) return ['data', 'Informe uma data válida.']; if (val == null || Number.isNaN(val) || val <= 0) return ['valor', 'Informe um valor maior que zero.']; if (val > limite + 0.004) return ['valor', `O valor não pode passar do que está em aberto (${moeda(limite)}).`]; return null; },
    salvar: async (v) => {
      const p = { id: base?.id ?? uid(), data: v.data, valor: r2(numero(v.valor)), forma: v.forma, obs: v.obs };
      await db.put('financeiro', { ...r, pagamentos: base ? r.pagamentos.map((x) => (x.id === p.id ? p : x)) : [...(r.pagamentos ?? []), p], atualizadoEm: agora() });
      toast('Pagamento salvo'); back(voltar);
    },
  }).pagina;
}

/* ---------- Despesa ---------- */
async function viewDespesa({ params }) {
  const editando = params.id != null, base = editando ? await db.get('financeiro', params.id) : null;
  if (editando && (!base || base.tipo !== 'despesa')) return registroAusente(rotaF());
  const voltar = rotaF();
  const defs = [{ k: 'descricao', rot: 'Descrição *', tipo: 'texto', max: 100 }, { k: 'categoria', rot: 'Categoria', tipo: 'sel', opcoes: CAT_DESP }, { k: 'valor', rot: 'Valor (R$) *', tipo: 'num', ph: '0,00' }, { k: 'data', rot: 'Data *', tipo: 'data' },
    { k: 'forma', rot: 'Forma de pagamento', tipo: 'sel', opcoes: Object.entries(FORMAS), vazio: 'Não informar' }, { k: 'obs', rot: 'Observações', tipo: 'area' }];
  const excluir = async () => {
    if (!(await confirmar({ titulo: 'Excluir despesa?', mensagem: `“${base.descricao}” (${moeda(base.valor)}) será apagada definitivamente.`, rotulo: 'Excluir', perigo: true }))) return;
    await db.remove('financeiro', base.id); toast('Despesa excluída'); replace(voltar, true);
  };
  return paginaForm({
    title: editando ? 'Editar despesa' : 'Nova despesa', voltar, defs,
    valores: { descricao: base?.descricao ?? '', categoria: base?.categoria ?? CAT_DESP[0], valor: emTexto(base?.valor), data: base?.data ?? hojeISO(), forma: base?.forma ?? '', obs: base?.obs ?? '' },
    layout: (n) => [n.descricao, n.categoria, dupla(n.valor, n.data), n.forma, n.obs],
    validar: (v) => { const val = numero(v.valor); if (!v.descricao) return ['descricao', 'Informe a descrição.']; if (val == null || Number.isNaN(val) || val <= 0 || val > 1e7) return ['valor', 'Informe um valor maior que zero.']; if (!dataOk(v.data)) return ['data', 'Informe uma data válida.']; return null; },
    salvar: async (v) => {
      await db.put('financeiro', { ...base, id: base?.id ?? uid(), alunoId: null, tipo: 'despesa', descricao: v.descricao, categoria: v.categoria, valor: numero(v.valor), data: v.data, forma: v.forma, obs: v.obs, criadoEm: base?.criadoEm ?? agora(), atualizadoEm: agora() });
      toast('Despesa salva'); back(voltar);
    },
    depois: editando ? [h('button', { class: 'btn block perigo', type: 'button', style: 'margin-top:12px', onclick: excluir }, 'Excluir despesa')] : [],
  }).pagina;
}

/* ---------- Aba do aluno ---------- */
async function viewAluno({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const lan = (await db.porIndice('financeiro', 'alunoId', a.id)).filter((l) => l.tipo === 'receita').sort((x, y) => y.vencimento.localeCompare(x.vencimento));
  const R = resumo(lan, '', '');
  const pacotes = lan.filter((r) => r.aulas > 0), contratadas = pacotes.reduce((t, r) => t + r.aulas, 0);
  const desde = pacotes.map((r) => r.vencimento).sort()[0], usadas = desde ? (await db.porIndice('agenda', 'alunoId', a.id)).filter((x) => x.status === 'realizado' && x.data >= desde).length : 0;
  return {
    title: 'Financeiro', back: '/alunos', tab: 'alunos',
    content: h('div', { class: 'page' }, ...topoAluno(a, 'financeiro'),
      h('div', { class: 'metricas' }, metrica('Total cobrado', moeda(R.faturado)), metrica('Recebido', moeda(R.recebido), 'ok'), metrica('Em aberto', moeda(R.pendente)), metrica('Atrasado', moeda(R.atrasado), R.atrasado > 0 ? 'neg' : '')),
      contratadas > 0 && h('div', { class: 'cartao' }, h('div', { class: 'row-title' }, 'Pacote de aulas'), h('div', { class: 'row-sub', style: 'white-space:normal' }, `${usadas} de ${contratadas} aulas realizadas · saldo ${Math.max(0, contratadas - usadas)} (conta os atendimentos marcados como “Presente” na agenda desde o primeiro pacote, ${fmtData(desde)})`)),
      h('div', { class: 'barra' }, h('a', { class: 'btn primary', href: `#${rotaF(`/receita/nova/${enc(a.id)}`)}` }, icon('plus', 18), 'Receita'), h('a', { class: 'btn', href: `#/relatorios/${enc(a.id)}` }, icon('file', 18), 'Relatórios')),
      h('h3', { class: 'sec' }, `Histórico · ${lan.length}`),
      lan.length ? h('div', { class: 'grupo' }, ...lan.map((r) => linhaReceita(r, new Map([[a.id, a.nome]])))) : h('div', { class: 'cartao vazio-card' }, h('p', null, 'Nenhuma cobrança deste aluno.'))),
  };
}

async function widget() {
  const lan = await db.getAll('financeiro');
  if (!lan.length) return null;
  const R = resumoMes(lan, mesDe(hojeISO())), atr = receitas(lan).filter((r) => emAtraso(r));
  return h('a', { class: 'cartao', href: '#/financeiro', style: 'display:block;text-decoration:none;color:inherit' }, h('p', { class: 'vazio-titulo', style: 'font-size:17px;text-align:left' }, `Financeiro · ${nomeMes(mesDe(hojeISO()))}`),
    h('div', { class: 'linha', style: 'padding:4px 0' }, h('span', { class: 'rot' }, 'Recebido'), h('span', { class: 'val' }, moeda(R.recebido))),
    h('div', { class: 'linha', style: 'padding:4px 0' }, h('span', { class: 'rot' }, 'A receber'), h('span', { class: 'val' }, moeda(R.pendente))),
    atr.length > 0 && h('div', { class: 'linha', style: 'padding:4px 0;color:var(--danger)' }, h('span', null, 'Atrasadas'), h('span', { class: 'val' }, `${atr.length} · ${moeda(soma(atr.map(saldo)))}`)));
}

export function register() {
  route('/financeiro', viewPainel);
  route('/financeiro/receita/nova', viewFormReceita);
  route('/financeiro/receita/nova/:aid', viewFormReceita);
  route('/financeiro/receita/:id', viewReceita);
  route('/financeiro/receita/:id/editar', viewFormReceita);
  route('/financeiro/receita/:id/pagar', viewPagamento);
  route('/financeiro/receita/:id/pagamento/:pid', viewPagamento);
  route('/financeiro/despesa/nova', viewDespesa);
  route('/financeiro/despesa/:id', viewDespesa);
  route('/alunos/:id/financeiro', viewAluno);
  registry.addTab({ id: 'financeiro', label: 'Financeiro', icon: 'dollar', path: '/financeiro', order: 30 });
  registry.addProfileTab({ id: 'financeiro', label: 'Financeiro', order: 50, path: (id) => rotaAluno(id, '/financeiro') });
  registry.addDashboardWidget({ id: 'financeiro', order: 20, render: widget });
  registry.onAlunoDelete((id) => db.removePorAluno(['financeiro'], id));
}
