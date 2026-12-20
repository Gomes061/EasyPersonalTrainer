import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, go, replace, back } from '../core/router.js';
import { abasPerfil } from '../core/forms.js';
import { h, icon, norm, digitos, fmtData, fmtDataHora, idade, iniciais, corAvatar, hojeISO, confirmar, toast } from '../core/ui.js';

const STORE = 'alunos';
export const STATUS = { ativo: 'Ativo', pausado: 'Pausado', inativo: 'Inativo' };
const STATUS_PLURAL = { ativo: 'Ativos', pausado: 'Pausados', inativo: 'Inativos' };
const SEXO = { f: 'Feminino', m: 'Masculino', o: 'Outro' };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/* ---------- Dados (reutilizáveis pelos próximos módulos) ---------- */
export const listarAlunos = async () =>
  (await db.getAll(STORE)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
export const obterAluno = (id) => db.get(STORE, id);

export async function salvarAluno(dados) {
  const agora = new Date().toISOString();
  const antigo = dados.id ? await db.get(STORE, dados.id) : null;
  return db.put(STORE, { ...antigo, ...dados, id: antigo?.id ?? dados.id ?? uid(), criadoEm: antigo?.criadoEm ?? agora, atualizadoEm: agora });
}

export async function excluirAluno(id) {
  for (const gancho of registry.alunoDeleteHooks()) await gancho(id); // módulos futuros limpam seus dados
  await db.remove(STORE, id);
}

/* ---------- Helpers de tela ---------- */
export const filtro = { q: '', status: 'todos' }; // lembrado ao voltar para a lista
const plural = (n) => (n === 1 ? '1 aluno' : `${n} alunos`);
const hrefAluno = (a, fim = '') => `#/alunos/${encodeURIComponent(a.id)}${fim}`;
const avatar = (a, grande) => h('span', { class: `avatar${grande ? ' grande' : ''}`, style: `background:${corAvatar(a.id)}`, 'aria-hidden': 'true' }, iniciais(a.nome));
const badge = (s) => h('span', { class: `badge ${s}` }, STATUS[s] ?? s);

function linhaAluno(a, sub) {
  return h('a', { class: 'row', href: hrefAluno(a) },
    avatar(a),
    h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, a.nome), sub !== '' && h('div', { class: 'row-sub' }, sub ?? (a.objetivo || a.telefone || ''))),
    a.status !== 'ativo' && badge(a.status),
    h('span', { class: 'chev' }, icon('chevron', 20)));
}

// Linha da lista com botões rápidos (WhatsApp e agendar) sem precisar abrir o perfil
function comAtalhos(a) {
  const zap = digitos(a.telefone).length >= 10;
  return h('div', { class: 'lin' }, linhaAluno(a),
    zap && h('a', { class: 'qa zap', href: linkWhats(a.telefone), target: '_blank', rel: 'noopener', 'aria-label': `WhatsApp de ${a.nome}` }, icon('chat', 20)),
    a.status === 'ativo' && h('a', { class: 'qa', href: `#/agenda/novo/${encodeURIComponent(a.id)}`, 'aria-label': `Agendar ${a.nome}` }, icon('calendar', 20)));
}

const naoEncontrado = () => ({
  title: 'Aluno', back: '/alunos', tab: 'alunos',
  content: h('div', { class: 'page vazio' },
    h('p', { class: 'vazio-titulo' }, 'Aluno não encontrado'), h('p', null, 'Ele pode ter sido excluído.'),
    h('a', { class: 'btn', href: '#/alunos', dataset: { replace: '' } }, 'Ver alunos')),
});

function maskTel(v) {
  if (v.trim().startsWith('+')) return v;
  const d = digitos(v).slice(0, 11);
  if (!d) return '';
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function linkWhats(tel) {
  let d = digitos(tel);
  if (d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}`;
}

/* ---------- Lista ---------- */
async function viewLista() {
  const todos = await listarAlunos();
  const novo = h('a', { class: 'icon-btn', href: '#/alunos/novo', 'aria-label': 'Novo aluno' }, icon('plus', 26));
  const pagina = { title: 'Alunos', tab: 'alunos', actions: [novo] };

  if (!todos.length) {
    return { ...pagina, content: h('div', { class: 'page vazio' },
      h('p', { class: 'vazio-titulo' }, 'Nenhum aluno cadastrado'),
      h('p', null, 'Cadastre seu primeiro aluno para começar.'),
      h('a', { class: 'btn primary', href: '#/alunos/novo' }, 'Cadastrar aluno')) };
  }

  const lista = h('div');
  const rodape = h('p', { class: 'rodape' });
  const n = (s) => (s === 'todos' ? todos.length : todos.filter((a) => a.status === s).length);

  const desenhar = () => {
    const q = norm(filtro.q);
    const qNum = digitos(filtro.q);
    const itens = todos.filter((a) => (filtro.status === 'todos' || a.status === filtro.status)
      && (!q || norm(a.nome).includes(q) || (qNum.length >= 3 && digitos(a.telefone).includes(qNum))));
    lista.replaceChildren(itens.length
      ? h('div', { class: 'grupo' }, ...itens.map((a) => comAtalhos(a)))
      : h('p', { class: 'vazio' }, 'Nenhum aluno encontrado.'));
    rodape.textContent = itens.length === todos.length ? plural(todos.length) : `${itens.length} de ${plural(todos.length)}`;
  };

  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por situação' },
    ...['todos', ...Object.keys(STATUS)].map((s) => h('button', {
      type: 'button', class: 'chip', dataset: { s }, 'aria-pressed': String(filtro.status === s),
      onclick: () => {
        filtro.status = s;
        chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.s === s)));
        desenhar();
      },
    }, `${s === 'todos' ? 'Todos' : STATUS_PLURAL[s]} ${n(s)}`)));

  const busca = h('input', {
    class: 'busca', type: 'search', placeholder: 'Buscar aluno', value: filtro.q, autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Buscar aluno',
    oninput: (e) => { filtro.q = e.target.value; desenhar(); },
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });

  desenhar();
  return { ...pagina, content: h('div', { class: 'page' }, h('div', { class: 'busca-wrap' }, icon('search', 18), busca), chips, lista, rodape) };
}

/* ---------- Perfil ---------- */
async function viewPerfil({ params }) {
  const a = await obterAluno(params.id);
  if (!a) return naoEncontrado();

  const anos = idade(a.nascimento);
  const acao = (ic, rotulo, href, externo) => h('a', { class: 'acao', href, target: externo ? '_blank' : null, rel: externo ? 'noopener' : null }, icon(ic, 22), h('span', null, rotulo));
  const acoes = [
    digitos(a.telefone).length >= 8 && acao('phone', 'Ligar', `tel:${a.telefone.replace(/[^\d+]/g, '')}`),
    digitos(a.telefone).length >= 10 && acao('chat', 'WhatsApp', linkWhats(a.telefone), true),
    a.email && acao('mail', 'E-mail', `mailto:${a.email}`),
  ].filter(Boolean);

  const linha = (rot, val) => val && h('div', { class: 'linha' }, h('span', { class: 'rot' }, rot), h('span', { class: 'val' }, val));
  const dados = [
    linha('Telefone', a.telefone), linha('E-mail', a.email),
    linha('Nascimento', a.nascimento && `${fmtData(a.nascimento)}${anos != null ? ` (${anos} anos)` : ''}`),
    linha('Sexo', SEXO[a.sexo]), linha('Início', fmtData(a.inicio)),
  ].filter(Boolean);
  const bloco = (titulo, texto) => texto && h('section', null, h('h3', { class: 'sec' }, titulo), h('div', { class: 'cartao texto' }, texto));

  const content = h('div', { class: 'page' },
    h('div', { class: 'hero' }, avatar(a, true), h('h2', null, a.nome),
      h('div', { class: 'meta' }, badge(a.status), anos != null && h('span', null, `${anos} anos`), a.inicio && h('span', null, `Aluno desde ${fmtData(a.inicio)}`))),
    acoes.length > 0 && h('div', { class: 'acoes' }, ...acoes),
    abasPerfil(a, 'resumo'),
    dados.length > 0 && h('div', { class: 'grupo' }, ...dados),
    bloco('Objetivo', a.objetivo), bloco('Saúde, lesões e restrições', a.saude), bloco('Observações', a.observacoes));

  for (const s of registry.profileSections()) { // seções de módulos futuros (treinos, avaliações…)
    try { const el = await s.render(a); if (el) content.append(el); } catch (e) { console.error(`Seção "${s.id}":`, e); }
  }

  content.append(
    h('p', { class: 'rodape' }, `Cadastrado em ${fmtDataHora(a.criadoEm)}${a.atualizadoEm !== a.criadoEm ? ` · atualizado em ${fmtDataHora(a.atualizadoEm)}` : ''}`),
    h('button', { class: 'btn block perigo', type: 'button', onclick: () => remover(a) }, 'Excluir aluno'));

  return {
    title: 'Aluno', back: '/alunos', tab: 'alunos', content,
    actions: [h('a', { class: 'icon-btn', href: hrefAluno(a, '/editar'), 'aria-label': 'Editar aluno' }, icon('pencil', 22))],
  };
}

async function remover(a) {
  const ok = await confirmar({
    titulo: `Excluir ${a.nome}?`,
    mensagem: 'Todos os dados deste aluno (cadastro, anamnese, avaliações, fotos e vídeos) serão apagados deste aparelho. Esta ação não pode ser desfeita.',
    rotulo: 'Excluir', perigo: true,
  });
  if (!ok) return;
  await excluirAluno(a.id);
  toast('Aluno excluído');
  back('/alunos');
}

/* ---------- Cadastro / edição ---------- */
async function viewForm({ params }) {
  const editando = params.id != null;
  const base = editando ? await obterAluno(params.id) : null;
  if (editando && !base) return naoEncontrado();

  const opcoes = (mapa, vazio) => [vazio && h('option', { value: '' }, vazio), ...Object.entries(mapa).map(([v, t]) => h('option', { value: v }, t))];
  const select = (id, mapa, vazio, valor) => { const s = h('select', { id }, ...opcoes(mapa, vazio)); s.value = valor; return s; };
  const area = (id, linhas, ph, valor) => h('textarea', { id, rows: linhas, placeholder: ph, value: valor ?? '' });

  const f = {
    nome: h('input', { id: 'nome', type: 'text', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next', maxlength: 100, value: base?.nome ?? '' }),
    telefone: h('input', { id: 'telefone', type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '(00) 00000-0000', value: base?.telefone ?? '', oninput: (e) => { e.target.value = maskTel(e.target.value); } }),
    email: h('input', { id: 'email', type: 'email', inputmode: 'email', autocomplete: 'off', autocapitalize: 'none', value: base?.email ?? '' }),
    nascimento: h('input', { id: 'nascimento', type: 'date', min: '1900-01-01', max: hojeISO(), value: base?.nascimento ?? '' }),
    sexo: select('sexo', SEXO, 'Não informar', base?.sexo ?? ''),
    inicio: h('input', { id: 'inicio', type: 'date', value: base ? base.inicio ?? '' : hojeISO() }),
    status: select('status', STATUS, null, base?.status ?? 'ativo'),
    objetivo: area('objetivo', 2, 'Ex.: emagrecimento, hipertrofia, condicionamento…', base?.objetivo),
    saude: area('saude', 3, 'Lesões, doenças, medicamentos, restrições a exercícios…', base?.saude),
    observacoes: area('observacoes', 3, 'Preferências, rotina, anotações gerais…', base?.observacoes),
  };
  const rotulos = { nome: 'Nome *', telefone: 'Telefone / WhatsApp', email: 'E-mail', nascimento: 'Data de nascimento', sexo: 'Sexo', inicio: 'Início como aluno', status: 'Situação', objetivo: 'Objetivo', saude: 'Saúde, lesões e restrições', observacoes: 'Observações' };
  const campos = Object.keys(f).map((k) => h('div', { class: 'campo' }, h('label', { for: k }, rotulos[k]), f[k], h('small', { class: 'erro', id: `${k}-erro`, role: 'alert' })));

  const salvarBtn = h('button', { class: 'btn primary block', type: 'submit' }, editando ? 'Salvar alterações' : 'Cadastrar aluno');
  const form = h('form', { class: 'page', novalidate: true }, ...campos, salvarBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
    const erros = {};
    if (!v.nome) erros.nome = 'Informe o nome do aluno.';
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) erros.email = 'E-mail inválido.';
    if (v.telefone && digitos(v.telefone).length < 8) erros.telefone = 'Telefone incompleto.';
    if (v.nascimento && (!ISO.test(v.nascimento) || v.nascimento > hojeISO() || v.nascimento < '1900-01-01')) erros.nascimento = 'Data de nascimento inválida.';
    for (const k of Object.keys(f)) {
      $erro(k).textContent = erros[k] ?? '';
      if (erros[k]) f[k].setAttribute('aria-invalid', 'true'); else f[k].removeAttribute('aria-invalid');
    }
    const primeiro = Object.keys(erros)[0];
    if (primeiro) { f[primeiro].focus(); return; }

    salvarBtn.disabled = true;
    try {
      const salvo = await salvarAluno({ ...(base ? { id: base.id } : {}), ...v });
      toast(editando ? 'Alterações salvas' : 'Aluno cadastrado');
      if (editando) back(`/alunos/${encodeURIComponent(salvo.id)}`);
      else replace(`/alunos/${encodeURIComponent(salvo.id)}`, true);
    } catch (err) {
      console.error(err);
      toast('Não foi possível salvar. Tente novamente.', 'erro');
      salvarBtn.disabled = false;
    }
  });
  const $erro = (k) => form.querySelector(`#${k}-erro`);
  for (const k of Object.keys(f)) {
    f[k].addEventListener('input', () => { $erro(k).textContent = ''; f[k].removeAttribute('aria-invalid'); });
  }

  return {
    title: editando ? 'Editar aluno' : 'Novo aluno', tab: 'alunos', hideTabs: true, content: form,
    back: editando ? `/alunos/${encodeURIComponent(base.id)}` : '/alunos',
    actions: [h('button', { class: 'txt-btn', type: 'button', onclick: () => form.dispatchEvent(new Event('submit', { cancelable: true })) }, 'Salvar')],
  };
}

/* ---------- Cartões da tela inicial ---------- */
async function widgetResumo() {
  const todos = await listarAlunos();
  if (!todos.length) {
    return h('section', { class: 'cartao vazio-card' },
      h('p', { class: 'vazio-titulo' }, 'Nenhum aluno cadastrado'),
      h('p', null, 'Cadastre seu primeiro aluno para começar a organizar sua rotina.'),
      h('a', { class: 'btn primary', href: '#/alunos/novo' }, 'Cadastrar aluno'));
  }
  return h('section', null,
    h('h3', { class: 'sec' }, `Alunos · ${todos.length}`),
    h('div', { class: 'stats' }, ...Object.keys(STATUS).map((s) => h('a', {
      class: 'stat', href: '#/alunos', onclick: () => { filtro.status = s; filtro.q = ''; },
    }, h('strong', null, String(todos.filter((a) => a.status === s).length)), h('span', null, STATUS_PLURAL[s])))));
}

async function widgetAniversarios() {
  const [ano, mes, dia] = hojeISO().split('-').map(Number);
  const lista = (await listarAlunos())
    .filter((a) => a.status !== 'inativo' && ISO.test(a.nascimento ?? '') && Number(a.nascimento.slice(5, 7)) === mes)
    .sort((x, y) => Number(x.nascimento.slice(8)) - Number(y.nascimento.slice(8)));
  if (!lista.length) return null;
  return h('section', null, h('h3', { class: 'sec' }, 'Aniversariantes do mês'),
    h('div', { class: 'grupo' }, ...lista.map((a) => {
      const d = Number(a.nascimento.slice(8));
      const anos = ano - Number(a.nascimento.slice(0, 4));
      const sub = d === dia ? `Hoje · ${anos} anos` : d > dia ? `Faz ${anos} anos` : `Fez ${anos} anos`;
      return h('a', { class: 'row', href: hrefAluno(a) }, h('span', { class: 'dia' }, String(d)),
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, a.nome), h('div', { class: 'row-sub' }, sub)),
        h('span', { class: 'chev' }, icon('chevron', 20)));
    })));
}

async function widgetRecentes() {
  const recentes = (await listarAlunos()).sort((x, y) => y.criadoEm.localeCompare(x.criadoEm)).slice(0, 5);
  if (!recentes.length) return null;
  return h('section', null, h('h3', { class: 'sec' }, 'Cadastrados recentemente'),
    h('div', { class: 'grupo' }, ...recentes.map((a) => linhaAluno(a, `Desde ${fmtData(a.inicio) || fmtData(a.criadoEm.slice(0, 10))}`))));
}

export function register() {
  route('/alunos', viewLista);
  registry.addProfileTab({ id: 'resumo', label: 'Resumo', order: 0, path: (id) => `/alunos/${encodeURIComponent(id)}` });
  route('/alunos/novo', viewForm); // antes de /alunos/:id
  route('/alunos/:id', viewPerfil);
  route('/alunos/:id/editar', viewForm);
  registry.addTab({ id: 'alunos', label: 'Alunos', icon: 'users', path: '/alunos', order: 20 });
  registry.addDashboardWidget({ id: 'alunos-resumo', order: 10, render: widgetResumo });
  registry.addDashboardWidget({ id: 'aniversarios', order: 30, render: widgetAniversarios });
  registry.addDashboardWidget({ id: 'recentes', order: 40, render: widgetRecentes });
}
