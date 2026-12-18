/* Aba Avaliações: avaliações físicas (histórico + comparação) e testes funcionais personalizados.
   Tudo é registrado exatamente como digitado: nenhum protocolo, índice ou classificação é calculado. */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace, go } from '../core/router.js';
import { h, icon, norm, hojeISO, fmtData, fmtDataHora, confirmar, toast } from '../core/ui.js';
import { campo, seletor, erro, numero, emTexto, fmtNum, cheio, enc, acordeao, dado, rascunho, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente, limparRascunhosAluno } from '../core/forms.js';

const SUG_CIRC = ['Pescoço', 'Tórax', 'Cintura', 'Abdômen', 'Quadril', 'Braço direito', 'Braço esquerdo', 'Antebraço direito', 'Antebraço esquerdo', 'Coxa direita', 'Coxa esquerda', 'Panturrilha direita', 'Panturrilha esquerda'];
const SUG_DOBRAS = ['Tricipital', 'Subescapular', 'Peitoral', 'Axilar média', 'Suprailíaca', 'Abdominal', 'Coxa', 'Panturrilha'];
const CATS_TESTE = ['Força', 'Resistência muscular', 'Mobilidade', 'Equilíbrio', 'Capacidade funcional', 'Outros'];
const SUG_TESTES = ['Flexão de braço', 'Agachamento', 'Prancha', 'Sentar e alcançar', 'Equilíbrio unipodal', 'Teste de caminhada', 'Preensão manual'];
const MAX_COMPARAR = 6;
const arred = (n) => Math.round(n * 100) / 100;
const dif = (a, b) => { const d = arred(b - a); return `${d > 0 ? '+' : ''}${fmtNum(d)}`; };

const rotaAv = (alunoId, fim = '') => rotaAluno(alunoId, `/avaliacoes${fim}`);
const rotaTeste = (alunoId, fim = '') => rotaAluno(alunoId, `/testes${fim}`);

/* ---------- Lista: avaliações + testes ---------- */
function resumoAv(v) {
  return [v.peso != null && `Peso ${fmtNum(v.peso)} kg`, v.gordura != null && `Gordura ${fmtNum(v.gordura)}%`, v.massaMuscular != null && `Massa musc. ${fmtNum(v.massaMuscular)} ${v.massaUnid}`]
    .filter(Boolean).join(' · ') || 'Sem medidas principais';
}

async function viewLista({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const avs = (await db.porIndice('avaliacoes', 'alunoId', a.id)).sort((x, y) => y.data.localeCompare(x.data) || y.criadoEm.localeCompare(x.criadoEm));
  const testes = (await db.porIndice('testes', 'alunoId', a.id)).sort((x, y) => y.data.localeCompare(x.data));
  const sel = new Set();
  let comparando = false;

  const lista = h('div');
  const barra = h('div');
  const desenhar = () => {
    barra.replaceChildren();
    if (avs.length >= 2) {
      barra.append(h('div', { class: 'barra' },
        h('button', { class: 'btn pequeno', type: 'button', onclick: () => { comparando = !comparando; sel.clear(); desenhar(); } }, comparando ? 'Cancelar' : 'Comparar datas'),
        comparando && h('button', { class: 'btn pequeno primary', type: 'button', disabled: sel.size < 2, onclick: () => go(rotaAv(a.id, `/comparar/${[...sel].map(enc).join(',')}`)) }, `Ver comparação (${sel.size})`)));
    }
    lista.replaceChildren(avs.length ? h('div', { class: 'grupo' }, ...avs.map((v) => {
      const corpo = [h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, fmtData(v.data)), h('div', { class: 'row-sub' }, resumoAv(v)))];
      if (!comparando) return h('a', { class: 'row', href: `#${rotaAv(a.id, `/${enc(v.id)}`)}` }, ...corpo, h('span', { class: 'chev' }, icon('chevron', 20)));
      return h('button', { class: 'row', type: 'button', 'aria-pressed': String(sel.has(v.id)), onclick: () => {
        if (sel.has(v.id)) sel.delete(v.id);
        else if (sel.size >= MAX_COMPARAR) { toast(`Compare até ${MAX_COMPARAR} datas por vez.`); return; }
        else sel.add(v.id);
        desenhar();
      } }, ...corpo, h('span', { class: 'marca' }, icon('check', 14)));
    })) : h('div', { class: 'cartao vazio-card' }, h('p', null, 'Nenhuma avaliação registrada.'),
      h('a', { class: 'btn primary', href: `#${rotaAv(a.id, '/nova')}` }, 'Nova avaliação')));
  };
  desenhar();

  // testes agrupados por nome (mais recente primeiro)
  const grupos = new Map();
  for (const t of testes) { const k = norm(t.nome); (grupos.get(k) ?? grupos.set(k, []).get(k)).push(t); }

  return {
    title: 'Avaliações', back: '/alunos', tab: 'alunos',
    actions: [h('a', { class: 'icon-btn', href: `#${rotaAv(a.id, '/nova')}`, 'aria-label': 'Nova avaliação' }, icon('plus', 26))],
    content: h('div', { class: 'page' }, ...topoAluno(a, 'avaliacoes'),
      h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, `Avaliações físicas · ${avs.length}`)), barra, lista,
      h('div', { class: 'cab-sec' }, h('h3', { class: 'sec' }, `Testes funcionais · ${grupos.size}`), h('a', { href: `#${rotaTeste(a.id, '/novo')}` }, 'Novo teste')),
      grupos.size ? h('div', { class: 'grupo' }, ...[...grupos.values()].map((g) => h('a', { class: 'row', href: `#${rotaTeste(a.id, `/historico/${enc(g[0].nome)}`)}` },
        h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, g[0].nome),
          h('div', { class: 'row-sub' }, `${g[0].resultado}${g[0].unidade ? ` ${g[0].unidade}` : ''} · ${fmtData(g[0].data)}${g.length > 1 ? ` · ${g.length} registros` : ''}`)),
        h('span', { class: 'chev' }, icon('chevron', 20)))))
        : h('p', { class: 'nota', style: 'margin:0 16px 20px' }, 'Crie testes com os nomes, unidades e protocolos que você usa. Nada é pré-definido.')),
  };
}

/* ---------- Visualização de uma avaliação ---------- */
async function viewAvaliacao({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const v = await db.get('avaliacoes', params.aid);
  if (!v || v.alunoId !== a.id) return registroAusente(rotaAv(params.id));

  const linha = (rot, val) => cheio(val) && dado(rot, h('div', { class: 'txt' }, String(val)));
  const lista = (itens, un) => itens.map((i) => dado(i.nome, h('div', { class: 'txt' }, `${fmtNum(i.valor)} ${un}`)));
  const gen = [
    linha('Peso', v.peso != null && `${fmtNum(v.peso)} kg`), linha('Estatura', v.estatura != null && `${fmtNum(v.estatura)} cm`),
    linha('Percentual de gordura', v.gordura != null && `${fmtNum(v.gordura)}%${v.metodoGordura ? ` (${v.metodoGordura})` : ''}`),
    linha('Massa muscular', v.massaMuscular != null && `${fmtNum(v.massaMuscular)} ${v.massaUnid}`),
    linha('Frequência cardíaca de repouso', v.fcRepouso != null && `${fmtNum(v.fcRepouso)} bpm`),
    linha('Pressão arterial', (v.paSis != null || v.paDia != null) && `${v.paSis != null ? fmtNum(v.paSis) : '?'} / ${v.paDia != null ? fmtNum(v.paDia) : '?'} mmHg`),
  ].filter(Boolean);
  const bloco = (t, filhos) => filhos.length > 0 && h('div', { class: 'cartao' }, h('h3', { class: 'sec', style: 'margin:0 0 4px' }, t), ...filhos);

  return {
    title: fmtData(v.data), back: rotaAv(a.id), tab: 'alunos', hideTabs: true,
    actions: [h('a', { class: 'icon-btn', href: `#${rotaAv(a.id, `/${enc(v.id)}/editar`)}`, 'aria-label': 'Editar avaliação' }, icon('pencil', 22))],
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, `${a.nome} · avaliação de ${fmtData(v.data)}`),
      bloco('Medidas gerais', gen), bloco('Circunferências', lista(v.circ, 'cm')), bloco('Dobras cutâneas', lista(v.dobras, 'mm')),
      cheio(v.obs) && h('div', { class: 'cartao' }, h('h3', { class: 'sec', style: 'margin:0 0 4px' }, 'Observações'), h('div', { class: 'txt', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, v.obs)),
      !gen.length && !v.circ.length && !v.dobras.length && !cheio(v.obs) && h('p', { class: 'vazio' }, 'Sem medidas.'),
      h('p', { class: 'rodape' }, `Registrada em ${fmtDataHora(v.criadoEm)}${v.atualizadoEm !== v.criadoEm ? ` · atualizada em ${fmtDataHora(v.atualizadoEm)}` : ''}`),
      h('button', { class: 'btn block perigo', type: 'button', onclick: async () => {
        const ok = await confirmar({ titulo: 'Excluir avaliação?', mensagem: `Avaliação de ${fmtData(v.data)}. Esta ação não pode ser desfeita.`, rotulo: 'Excluir', perigo: true });
        if (!ok) return;
        await db.remove('avaliacoes', v.id); await rascunho(`avaliacao:${a.id}:${v.id}`).limpar();
        toast('Avaliação excluída'); back(rotaAv(a.id));
      } }, 'Excluir avaliação')),
  };
}

/* ---------- Formulário (nova / editar) ---------- */
function listaDin(id, un, sugestoes, inicial) {
  const dl = h('datalist', { id: `${id}-sug` }, ...sugestoes.map((s) => h('option', { value: s })));
  const corpo = h('div');
  const linhas = [];
  const nova = (n = '', val = '') => {
    const nome = h('input', { type: 'text', placeholder: 'Nome', list: `${id}-sug`, autocapitalize: 'sentences', value: n, 'aria-label': 'Nome da medida' });
    const valor = h('input', { type: 'text', inputmode: 'decimal', placeholder: un, value: val, 'aria-label': `Valor em ${un}` });
    const lin = h('div', { class: 'din-linha' }, h('div', { class: 'campo' }, nome), h('div', { class: 'campo' }, valor),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remover linha', onclick: () => { lin.remove(); linhas.splice(linhas.findIndex((l) => l.lin === lin), 1); corpo.dispatchEvent(new Event('input', { bubbles: true })); } }, icon('trash', 20)));
    linhas.push({ lin, nome, valor });
    corpo.append(lin);
    return nome;
  };
  (inicial.length ? inicial : []).forEach(([n, v]) => nova(n, v));
  const el = h('div', null, dl, corpo, h('button', { class: 'btn block', type: 'button', onclick: () => nova().focus() }, icon('plus', 18), 'Adicionar medida'));
  return { el, ler: () => linhas.map((l) => [l.nome.value.trim(), l.valor.value.trim()]), qtd: () => linhas.length };
}

async function viewFormAv({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const editando = params.aid != null;
  const base = editando ? await db.get('avaliacoes', params.aid) : null;
  if (editando && (!base || base.alunoId !== a.id)) return registroAusente(rotaAv(a.id));
  const rasc = rascunho(`avaliacao:${a.id}:${editando ? base.id : 'nova'}`);
  const salvoRasc = await rasc.ler();

  const pares = (itens) => (itens ?? []).map((i) => [i.nome, emTexto(i.valor)]);
  const ini = salvoRasc?.obj ?? {
    data: base?.data ?? hojeISO(), peso: emTexto(base?.peso), estatura: emTexto(base?.estatura), gordura: emTexto(base?.gordura), metodoGordura: base?.metodoGordura ?? '',
    massaMuscular: emTexto(base?.massaMuscular), massaUnid: base?.massaUnid ?? 'kg', fcRepouso: emTexto(base?.fcRepouso), paSis: emTexto(base?.paSis), paDia: emTexto(base?.paDia),
    obs: base?.obs ?? '', circ: pares(base?.circ), dobras: pares(base?.dobras),
  };
  const txt = (id, ph, v) => h('input', { id, type: 'text', inputmode: 'decimal', placeholder: ph, value: v ?? '' });
  const f = {
    data: h('input', { id: 'data', type: 'date', max: hojeISO(), value: ini.data }),
    peso: txt('peso', 'kg', ini.peso), estatura: txt('estatura', 'cm', ini.estatura),
    gordura: txt('gordura', '%', ini.gordura), metodoGordura: h('input', { id: 'metodoGordura', type: 'text', placeholder: 'Opcional: como foi medido', value: ini.metodoGordura }),
    massaMuscular: txt('massaMuscular', 'Valor', ini.massaMuscular), massaUnid: seletor('massaUnid', ['kg', '%'], ini.massaUnid, null),
    fcRepouso: txt('fcRepouso', 'bpm', ini.fcRepouso), paSis: txt('paSis', 'Sistólica', ini.paSis), paDia: txt('paDia', 'Diastólica', ini.paDia),
    obs: h('textarea', { id: 'obs', rows: 4, placeholder: 'Observações gerais da avaliação', value: ini.obs }),
  };
  f.massaUnid.querySelector('option[value=""]')?.remove();
  f.massaUnid.value = ini.massaUnid;
  const circ = listaDin('circ', 'cm', SUG_CIRC, ini.circ);
  const dobras = listaDin('dobras', 'mm', SUG_DOBRAS, ini.dobras);

  const estado = () => ({
    ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()])), data: f.data.value, massaUnid: f.massaUnid.value,
    circ: circ.ler(), dobras: dobras.ler(),
  });
  const status = h('small', { class: 'dica', style: 'text-align:center;margin:0 0 12px' }, 'Rascunho salvo automaticamente neste aparelho.');
  const salvarBtn = h('button', { class: 'btn primary block', type: 'submit' }, editando ? 'Salvar alterações' : 'Salvar avaliação');
  const form = h('form', { novalidate: true },
    campo('Data da avaliação *', f.data),
    h('div', { class: 'dupla' }, campo('Peso (kg)', f.peso), campo('Estatura (cm)', f.estatura)),
    acordeao('Circunferências', null, [circ.el], ini.circ.length > 0),
    acordeao('Dobras cutâneas', null, [dobras.el], ini.dobras.length > 0),
    acordeao('Composição corporal', null, [
      campo('Percentual de gordura (%)', f.gordura, 'Digite o valor obtido; o app não calcula.'), campo('Método (opcional)', f.metodoGordura),
      h('div', { class: 'dupla' }, campo('Massa muscular', f.massaMuscular), campo('Unidade', f.massaUnid))], !!(ini.gordura || ini.massaMuscular)),
    acordeao('Frequência cardíaca e pressão', null, [
      campo('FC de repouso (bpm)', f.fcRepouso), h('div', { class: 'dupla' }, campo('PA sistólica (mmHg)', f.paSis), campo('PA diastólica (mmHg)', f.paDia))], !!(ini.fcRepouso || ini.paSis || ini.paDia)),
    h('div', { style: 'height:16px' }), campo('Observações gerais', f.obs), status, salvarBtn);
  form.addEventListener('input', (e) => {
    rasc.gravar(estado()); status.textContent = 'Alterações ainda não salvas (rascunho guardado neste aparelho).';
    if (e.target.id) erro(form, e.target.id, '');
  });

  const num = (id, rot, min, max) => {
    const n = numero(f[id].value);
    if (Number.isNaN(n) || (n != null && (n < min || n > max))) { erro(form, id, `${rot}: informe um número entre ${fmtNum(min)} e ${fmtNum(max)}.`); return undefined; }
    return n;
  };
  const lerLista = (l, rot, max) => {
    const saida = [];
    for (const [nome, val] of l.ler()) {
      if (!nome && !val) continue;
      const n = numero(val);
      if (!nome || n == null || Number.isNaN(n) || n <= 0 || n > max) { toast(`${rot}: preencha nome e valor válidos (ou remova a linha).`, 'erro'); return null; }
      saida.push({ nome, valor: n });
    }
    return saida;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    for (const k of Object.keys(f)) erro(form, f[k].id, '');
    if (!f.data.value || f.data.value > hojeISO() || f.data.value < '1900-01-01') { erro(form, 'data', 'Informe uma data válida (não futura).'); f.data.focus(); return; }
    const m = {
      peso: num('peso', 'Peso', 1, 500), estatura: num('estatura', 'Estatura', 30, 260), gordura: num('gordura', 'Percentual de gordura', 0, 100),
      massaMuscular: num('massaMuscular', 'Massa muscular', 0.01, f.massaUnid.value === '%' ? 100 : 500), fcRepouso: num('fcRepouso', 'FC', 20, 250),
      paSis: num('paSis', 'PA sistólica', 40, 300), paDia: num('paDia', 'PA diastólica', 20, 200),
    };
    if (Object.values(m).some((x) => x === undefined)) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
    if (m.paSis != null && m.paDia != null && m.paDia >= m.paSis) { erro(form, 'paDia', 'A diastólica deve ser menor que a sistólica.'); return; }
    const cs = lerLista(circ, 'Circunferências', 400); if (!cs) return;
    const ds = lerLista(dobras, 'Dobras cutâneas', 100); if (!ds) return;
    const obs = f.obs.value.trim();
    if (!Object.values(m).some((x) => x != null) && !cs.length && !ds.length && !obs) { toast('Preencha ao menos uma medida ou observação.', 'erro'); return; }

    salvarBtn.disabled = true;
    try {
      const agora = new Date().toISOString();
      const reg = { id: base?.id ?? uid(), alunoId: a.id, data: f.data.value, ...m, metodoGordura: f.metodoGordura.value.trim(), massaUnid: f.massaUnid.value, circ: cs, dobras: ds, obs, criadoEm: base?.criadoEm ?? agora, atualizadoEm: agora };
      await db.put('avaliacoes', reg);
      await rasc.limpar();
      toast(editando ? 'Avaliação atualizada' : 'Avaliação salva');
      if (editando) back(rotaAv(a.id, `/${enc(reg.id)}`)); else replace(rotaAv(a.id, `/${enc(reg.id)}`), true);
    } catch (err) {
      console.error(err); toast('Não foi possível salvar. Tente novamente.', 'erro'); salvarBtn.disabled = false;
    }
  });

  const descartar = salvoRasc && h('div', { class: 'cartao aviso' }, h('p', null, `Rascunho recuperado (${fmtDataHora(salvoRasc.em)}).`),
    h('button', { class: 'btn pequeno', type: 'button', onclick: async () => { await rasc.limpar(); replace(editando ? rotaAv(a.id, `/${enc(base.id)}/editar`) : rotaAv(a.id, '/nova')); } }, 'Descartar rascunho'));
  return {
    title: editando ? 'Editar avaliação' : 'Nova avaliação', back: editando ? rotaAv(a.id, `/${enc(base.id)}`) : rotaAv(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, a.nome), descartar, form),
    actions: [h('button', { class: 'txt-btn', type: 'button', onclick: () => form.requestSubmit() }, 'Salvar')],
  };
}

/* ---------- Comparação ---------- */
async function viewComparar({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const ids = [...new Set(params.ids.split(',').map((s) => { try { return decodeURIComponent(s); } catch { return ''; } }).filter(Boolean))].slice(0, MAX_COMPARAR);
  const avs = (await Promise.all(ids.map((i) => db.get('avaliacoes', i)))).filter((v) => v && v.alunoId === a.id).sort((x, y) => x.data.localeCompare(y.data) || x.criadoEm.localeCompare(y.criadoEm));
  if (avs.length < 2) return registroAusente(rotaAv(a.id));

  const simples = (campoNome, un) => (v) => (v[campoNome] != null ? { t: `${fmtNum(v[campoNome])}`, n: v[campoNome], u: un } : null);
  const fixas = [
    ['Peso (kg)', simples('peso', 'kg')], ['Estatura (cm)', simples('estatura', 'cm')], ['Gordura (%)', simples('gordura', '%')],
    ['Massa muscular', (v) => (v.massaMuscular != null ? { t: `${fmtNum(v.massaMuscular)} ${v.massaUnid}`, n: v.massaMuscular, u: v.massaUnid } : null)],
    ['FC repouso (bpm)', simples('fcRepouso', 'bpm')],
    ['Pressão (mmHg)', (v) => (v.paSis != null || v.paDia != null ? { t: `${v.paSis != null ? fmtNum(v.paSis) : '?'}/${v.paDia != null ? fmtNum(v.paDia) : '?'}`, n: null } : null)],
  ];
  const nomes = (campoNome) => { const m = new Map(); avs.forEach((v) => v[campoNome].forEach((i) => m.has(norm(i.nome)) || m.set(norm(i.nome), i.nome))); return [...m]; };
  const dinamicas = (campoNome, un) => nomes(campoNome).map(([k, nome]) => [`${nome} (${un})`, (v) => { const i = v[campoNome].find((x) => norm(x.nome) === k); return i ? { t: fmtNum(i.valor), n: i.valor, u: un } : null; }]);

  const linhaTab = ([rot, get]) => {
    const cels = avs.map(get);
    if (cels.every((c) => !c)) return null;
    const com = cels.filter(Boolean);
    let delta = '';
    if (com.length >= 2 && com[0].n != null && com.at(-1).n != null && com[0].u === com.at(-1).u) delta = dif(com[0].n, com.at(-1).n);
    return h('tr', null, h('td', null, rot), ...cels.map((c) => h('td', null, c?.t ?? '—')), h('td', { class: 'delta' }, delta || '—'));
  };
  const grupo = (titulo, defs) => { const trs = defs.map(linhaTab).filter(Boolean); return trs.length ? [h('tr', null, h('td', { class: 'grupo-th', colspan: avs.length + 2 }, titulo)), ...trs] : []; };
  const corpo = [...fixas.map(linhaTab).filter(Boolean), ...grupo('Circunferências', dinamicas('circ', 'cm')), ...grupo('Dobras cutâneas', dinamicas('dobras', 'mm'))];

  return {
    title: 'Comparação', back: rotaAv(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, `${a.nome} · ${avs.length} avaliações, da mais antiga à mais recente`),
      corpo.length ? h('div', { class: 'tabela-wrap' }, h('table', { class: 'tabela' },
        h('thead', null, h('tr', null, h('th', null, ''), ...avs.map((v) => h('th', null, fmtData(v.data))), h('th', null, 'Variação'))), h('tbody', null, ...corpo)))
        : h('p', { class: 'vazio' }, 'Nenhuma medida registrada nessas avaliações.'),
      h('p', { class: 'nota', style: 'margin:0 16px 20px' }, '“Variação” é a diferença entre o primeiro e o último valor registrado, apenas onde há dois valores numéricos na mesma unidade. “—” = não informado.')),
  };
}

/* ---------- Testes funcionais ---------- */
async function viewFormTeste({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const repetir = params.tid != null && location.hash.includes('/testes/repetir/');
  const editando = params.tid != null && !repetir;
  const origem = params.tid != null ? await db.get('testes', params.tid) : null;
  if (params.tid != null && (!origem || origem.alunoId !== a.id)) return registroAusente(rotaAv(a.id));
  const base = editando ? origem : null;
  const rasc = rascunho(`teste:${a.id}:${editando ? base.id : 'novo'}`);
  const salvoRasc = repetir || editando ? null : await rasc.ler();
  const nomesUsados = [...new Set((await db.porIndice('testes', 'alunoId', a.id)).map((t) => t.nome))];

  const ini = salvoRasc?.obj ?? { nome: origem?.nome ?? '', categoria: origem?.categoria ?? '', resultado: editando ? origem.resultado : '', unidade: origem?.unidade ?? '', data: editando ? origem.data : hojeISO(), protocolo: origem?.protocolo ?? '', obs: editando ? origem.obs : '' };
  const f = {
    nome: h('input', { id: 'nome', type: 'text', list: 'sug-testes', autocapitalize: 'sentences', maxlength: 80, value: ini.nome }),
    categoria: seletor('categoria', CATS_TESTE, ini.categoria, 'Sem categoria'),
    resultado: h('input', { id: 'resultado', type: 'text', inputmode: 'decimal', maxlength: 40, placeholder: 'Como obtido', value: ini.resultado }),
    unidade: h('input', { id: 'unidade', type: 'text', maxlength: 20, placeholder: 'Ex.: repetições, s, cm', value: ini.unidade }),
    data: h('input', { id: 'data', type: 'date', max: hojeISO(), value: ini.data }),
    protocolo: h('textarea', { id: 'protocolo', rows: 3, placeholder: 'Como o teste foi aplicado (você define)', value: ini.protocolo }),
    obs: h('textarea', { id: 'obs', rows: 3, value: ini.obs }),
  };
  const status = h('small', { class: 'dica', style: 'text-align:center;margin:0 0 12px' }, repetir ? 'Dados copiados do último registro; informe o novo resultado.' : 'Rascunho salvo automaticamente neste aparelho.');
  const salvarBtn = h('button', { class: 'btn primary block', type: 'submit' }, editando ? 'Salvar alterações' : 'Salvar teste');
  const form = h('form', { novalidate: true },
    h('datalist', { id: 'sug-testes' }, ...[...new Set([...nomesUsados, ...SUG_TESTES])].map((n) => h('option', { value: n }))),
    campo('Nome do teste *', f.nome), campo('Categoria', f.categoria),
    h('div', { class: 'dupla' }, campo('Resultado *', f.resultado), campo('Unidade', f.unidade)),
    campo('Data *', f.data), campo('Protocolo utilizado', f.protocolo), campo('Observações', f.obs), status, salvarBtn);
  const estado = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]));
  form.addEventListener('input', (e) => { if (!editando && !repetir) rasc.gravar(estado()); if (e.target.id) erro(form, e.target.id, ''); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = estado();
    for (const k of Object.keys(f)) erro(form, f[k].id, '');
    const err = !v.nome ? ['nome', 'Informe o nome do teste.'] : !v.resultado ? ['resultado', 'Informe o resultado.'] : (!v.data || v.data > hojeISO()) ? ['data', 'Informe uma data válida (não futura).'] : null;
    if (err) { erro(form, err[0], err[1]); f[err[0]].focus(); return; }
    salvarBtn.disabled = true;
    try {
      const agora = new Date().toISOString();
      const reg = { id: base?.id ?? uid(), alunoId: a.id, ...v, criadoEm: base?.criadoEm ?? agora, atualizadoEm: agora };
      await db.put('testes', reg);
      await rasc.limpar();
      toast('Teste salvo');
      if (editando) back(rotaTeste(a.id, `/historico/${enc(reg.nome)}`)); else replace(rotaTeste(a.id, `/historico/${enc(reg.nome)}`), true);
    } catch (er) { console.error(er); toast('Não foi possível salvar. Tente novamente.', 'erro'); salvarBtn.disabled = false; }
  });

  const excluir = editando && h('button', { class: 'btn block perigo', type: 'button', style: 'margin-top:16px', onclick: async () => {
    const ok = await confirmar({ titulo: 'Excluir registro do teste?', mensagem: `${base.nome} · ${fmtData(base.data)}`, rotulo: 'Excluir', perigo: true });
    if (!ok) return;
    await db.remove('testes', base.id); await rasc.limpar(); toast('Registro excluído'); back(rotaAv(a.id));
  } }, 'Excluir registro');
  const descartar = salvoRasc && h('div', { class: 'cartao aviso' }, h('p', null, `Rascunho recuperado (${fmtDataHora(salvoRasc.em)}).`),
    h('button', { class: 'btn pequeno', type: 'button', onclick: async () => { await rasc.limpar(); replace(rotaTeste(a.id, '/novo')); } }, 'Descartar rascunho'));
  return {
    title: editando ? 'Editar teste' : repetir ? 'Repetir teste' : 'Novo teste', back: rotaAv(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, a.nome), descartar, form, excluir),
    actions: [h('button', { class: 'txt-btn', type: 'button', onclick: () => form.requestSubmit() }, 'Salvar')],
  };
}

async function viewHistoricoTeste({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const k = norm(params.nome);
  const regs = (await db.porIndice('testes', 'alunoId', a.id)).filter((t) => norm(t.nome) === k).sort((x, y) => y.data.localeCompare(x.data) || y.criadoEm.localeCompare(x.criadoEm));
  if (!regs.length) return registroAusente(rotaAv(a.id));

  const comparavel = (x, y) => { const nx = numero(x.resultado); const ny = numero(y.resultado); return nx != null && ny != null && !Number.isNaN(nx) && !Number.isNaN(ny) && norm(x.unidade) === norm(y.unidade); };
  const delta = (novo, velho) => (comparavel(velho, novo) ? dif(numero(velho.resultado), numero(novo.resultado)) : null);
  const total = regs.length > 1 ? delta(regs[0], regs.at(-1)) : null;

  return {
    title: regs[0].nome, back: rotaAv(a.id), tab: 'alunos', hideTabs: true,
    actions: [h('a', { class: 'icon-btn', href: `#${rotaTeste(a.id, `/repetir/${enc(regs[0].id)}`)}`, 'aria-label': 'Repetir teste' }, icon('plus', 26))],
    content: h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, `${a.nome} · ${regs.length} registro(s), do mais recente ao mais antigo`),
      total && h('div', { class: 'cartao' }, h('p', null, `Variação do primeiro ao último registro: `, h('strong', null, `${total}${regs[0].unidade ? ` ${regs[0].unidade}` : ''}`))),
      h('div', { class: 'grupo' }, ...regs.map((t, i) => {
        const d = i < regs.length - 1 ? delta(t, regs[i + 1]) : null;
        return h('a', { class: 'row', href: `#${rotaTeste(a.id, `/${enc(t.id)}`)}` },
          h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${t.resultado}${t.unidade ? ` ${t.unidade}` : ''}${d ? `  (${d})` : ''}`),
            h('div', { class: 'row-sub' }, [fmtData(t.data), t.categoria, t.protocolo].filter(Boolean).join(' · '))),
          h('span', { class: 'chev' }, icon('chevron', 20)));
      })),
      h('a', { class: 'btn primary block', href: `#${rotaTeste(a.id, `/repetir/${enc(regs[0].id)}`)}` }, 'Repetir este teste hoje')),
  };
}

export function register() {
  const A = '/alunos/:id';
  route(`${A}/avaliacoes`, viewLista);
  route(`${A}/avaliacoes/nova`, viewFormAv);
  route(`${A}/avaliacoes/comparar/:ids`, viewComparar);
  route(`${A}/avaliacoes/:aid`, viewAvaliacao);
  route(`${A}/avaliacoes/:aid/editar`, viewFormAv);
  route(`${A}/testes/novo`, viewFormTeste);
  route(`${A}/testes/historico/:nome`, viewHistoricoTeste);
  route(`${A}/testes/repetir/:tid`, viewFormTeste);
  route(`${A}/testes/:tid`, viewFormTeste);
  registry.addProfileTab({ id: 'avaliacoes', label: 'Avaliações', order: 20, path: (id) => rotaAv(id) });
  registry.onAlunoDelete(async (id) => { await db.removePorAluno(['avaliacoes', 'testes'], id); await limparRascunhosAluno(id); });
}
