/* Aba Anamnese do aluno: seções editáveis, rascunho automático e anamnese anterior (texto + anexos). */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace } from '../core/router.js';
import { h, icon, fmtDataHora, confirmar, toast } from '../core/ui.js';
import { campo, seletor, numero, emTexto, cheio, acordeao, dado, rascunho, topoAluno, rotaAluno, buscarAluno, alunoAusente, registroAusente, linhaAnexo, liberarUrls, limparRascunhosAluno } from '../core/forms.js';
import { obterConsentimento, ativo } from './consentimento.js';

// [chave, rótulo, tipo, linhas|opções, placeholder]
const CATS = [
  { id: 'objetivos', titulo: 'Identificação e objetivos', campos: [
    ['objetivoPrincipal', 'Objetivo principal', 'area', 2],
    ['objetivosSecundarios', 'Objetivos secundários', 'area', 2],
    ['historicoAtividade', 'Histórico de atividade física', 'area', 3],
    ['experiencia', 'Experiência com musculação', 'sel', ['Nenhuma', 'Iniciante', 'Intermediário', 'Avançado']],
    ['disponibilidade', 'Disponibilidade semanal', 'area', 2, 'Dias e horários possíveis'],
    ['preferencias', 'Preferências de treinamento', 'area', 2],
    ['dificuldades', 'Dificuldades relatadas', 'area', 2]] },
  { id: 'saude', titulo: 'Histórico de saúde', campos: [
    ['doencas', 'Doenças diagnosticadas', 'area', 2],
    ['cirurgias', 'Cirurgias', 'area', 2],
    ['lesoes', 'Lesões anteriores', 'area', 2],
    ['dores', 'Dores ou desconfortos atuais', 'area', 2],
    ['medicamentos', 'Medicamentos em uso', 'area', 2],
    ['familiar', 'Histórico familiar relevante', 'area', 2],
    ['restricoes', 'Restrições médicas', 'area', 2],
    ['acompanhamento', 'Acompanhamento com outros profissionais', 'area', 2],
    ['liberacao', 'Liberação / recomendações médicas', 'area', 2]] },
  { id: 'habitos', titulo: 'Hábitos de vida', campos: [
    ['sonoQualidade', 'Qualidade do sono', 'sel', ['Ruim', 'Regular', 'Boa', 'Ótima']],
    ['sonoHoras', 'Horas médias de sono por noite', 'num', null, 'Ex.: 7,5'],
    ['alimentacao', 'Alimentação', 'area', 3],
    ['agua', 'Consumo de água', 'linha', null, 'Ex.: cerca de 2 litros por dia'],
    ['estresse', 'Nível de estresse', 'sel', ['Baixo', 'Moderado', 'Alto', 'Muito alto']],
    ['trabalho', 'Rotina de trabalho', 'area', 2],
    ['atividadeFora', 'Atividade física fora do treino', 'area', 2]] },
  { id: 'observacoes', titulo: 'Observações profissionais', campos: [
    ['observacoes', 'Observações', 'area', 6, 'Impressões, pontos de atenção, condutas…']] },
  { id: 'anterior', titulo: 'Anamnese anterior (já preenchida)', campos: [
    ['textoAnterior', 'Texto da anamnese anterior', 'area', 10, 'Cole ou digite aqui o conteúdo de uma ficha que o aluno já preencheu.']] },
];
const cat = (id) => CATS.find((c) => c.id === id);
const vazia = (alunoId) => ({ id: alunoId, alunoId, campos: {}, anexos: [], porSecao: {}, criadoEm: null, atualizadoEm: null });
const obter = async (alunoId) => (await db.get('anamneses', alunoId)) ?? vazia(alunoId);
const rascunhoDe = (alunoId, catId) => rascunho(`anamnese:${alunoId}:${catId}`);

/* ---------- Visualização ---------- */
async function viewAnamnese({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const rec = await obter(a.id);
  const cons = await obterConsentimento(a.id);
  const vazio = !rec.atualizadoEm;

  const secoes = CATS.map((c) => {
    const n = c.campos.filter(([k]) => cheio(rec.campos[k])).length;
    const resumo = c.id === 'anterior'
      ? (cheio(rec.campos.textoAnterior) || rec.anexos.length ? `${rec.anexos.length} anexo(s)${cheio(rec.campos.textoAnterior) ? ' · com texto' : ''}` : 'Vazio')
      : (n ? `${n} de ${c.campos.length} preenchidos` : 'Não preenchido');
    const corpo = c.campos.map(([k, rot]) => dado(rot, cheio(rec.campos[k])
      ? h('div', { class: 'txt' }, String(rec.campos[k]))
      : h('div', { class: 'txt nada' }, 'Não preenchido')));
    if (c.id === 'anterior' && rec.anexos.length) corpo.push(h('div', { class: 'grupo', style: 'margin:12px 0 0' }, ...rec.anexos.map((x) => linhaAnexo(x))));
    corpo.push(h('a', { class: 'btn block cartao-btn', href: `#${rotaAluno(a.id, `/anamnese/editar/${c.id}`)}` }, icon('pencil', 18), n || rec.anexos.length ? 'Editar esta seção' : 'Preencher'));
    return acordeao(c.titulo, resumo, corpo);
  });

  return {
    title: 'Anamnese', back: '/alunos', tab: 'alunos',
    content: h('div', { class: 'page' }, ...topoAluno(a, 'anamnese'),
      !ativo(cons, 'saude') && h('div', { class: 'cartao aviso' },
        h('p', null, 'Consentimento para uso dos dados de saúde ainda não registrado.'),
        h('a', { class: 'btn pequeno', href: `#${rotaAluno(a.id, '/consentimento')}` }, 'Registrar consentimento')),
      vazio && h('p', { class: 'nota', style: 'margin:0 0 12px' }, 'Preencha só o que souber agora. Todos os campos podem ficar em branco e ser completados depois.'),
      ...secoes,
      h('p', { class: 'rodape' }, rec.atualizadoEm ? `Última atualização: ${fmtDataHora(rec.atualizadoEm)}` : 'Nenhuma anamnese registrada.')),
  };
}

/* ---------- Edição de uma seção ---------- */
function criarCampo([k, rot, tipo, extra, ph], valor) {
  const id = `f-${k}`;
  const el = tipo === 'area' ? h('textarea', { id, rows: extra ?? 3, placeholder: ph, value: valor ?? '' })
    : tipo === 'sel' ? seletor(id, extra, valor ?? '', 'Não informado')
    : tipo === 'num' ? h('input', { id, type: 'text', inputmode: 'decimal', placeholder: ph, value: valor ?? '' })
    : h('input', { id, type: 'text', placeholder: ph, value: valor ?? '' });
  return { k, rot, el, nodo: campo(rot, el) };
}

async function viewEditar({ params }) {
  liberarUrls();
  const a = await buscarAluno(params.id);
  const c = cat(params.cat);
  const voltar = rotaAluno(params.id, '/anamnese');
  if (!a || !c) return a ? registroAusente(voltar) : alunoAusente();
  const rec = await obter(a.id);
  const rasc = rascunhoDe(a.id, c.id);
  const salvoRasc = await rasc.ler();

  const base = { ...rec.campos, ...(salvoRasc?.obj ?? {}) };
  const campos = c.campos.map((d) => criarCampo(d, c.id === 'habitos' && d[0] === 'sonoHoras' ? emTexto(base[d[0]]) : base[d[0]]));
  const status = h('small', { class: 'dica', style: 'text-align:center;margin:0 0 12px' }, 'Rascunho salvo automaticamente. Toque em Salvar para gravar na anamnese.');
  const lerValores = () => Object.fromEntries(campos.map(({ k, el }) => [k, el.value.trim()]));

  const salvarBtn = h('button', { class: 'btn primary block', type: 'submit' }, 'Salvar');
  const form = h('form', { novalidate: true }, ...campos.map((x) => x.nodo), status, salvarBtn);
  form.addEventListener('input', () => { rasc.gravar(lerValores()); status.textContent = 'Alterações ainda não salvas (rascunho guardado neste aparelho).'; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lerValores();
    const horas = campos.find((x) => x.k === 'sonoHoras');
    if (horas) {
      const n = numero(v.sonoHoras);
      const el = form.querySelector('#f-sonoHoras-erro');
      if (Number.isNaN(n) || (n != null && (n < 0 || n > 24))) { el.textContent = 'Informe um número entre 0 e 24.'; horas.el.focus(); return; }
      el.textContent = '';
      v.sonoHoras = n == null ? '' : n;
    }
    const apagados = c.campos.filter(([k]) => cheio(rec.campos[k]) && !cheio(v[k])).map(([, r]) => r);
    if (apagados.length) {
      const ok = await confirmar({ titulo: 'Apagar informações?', mensagem: `Estes campos tinham conteúdo e ficarão vazios: ${apagados.join(', ')}.`, rotulo: 'Apagar e salvar', perigo: true });
      if (!ok) return;
    }
    salvarBtn.disabled = true;
    try {
      const agora = new Date().toISOString();
      const atual = await obter(a.id); // lê de novo: preserva anexos adicionados nesse meio-tempo
      for (const [k] of c.campos) { if (cheio(v[k])) atual.campos[k] = v[k]; else delete atual.campos[k]; }
      atual.porSecao[c.id] = agora;
      atual.atualizadoEm = agora;
      atual.criadoEm ??= agora;
      await db.put('anamneses', atual);
      await rasc.limpar();
      toast('Anamnese salva');
      back(voltar);
    } catch (err) {
      console.error(err);
      toast('Não foi possível salvar. Tente novamente.', 'erro');
      salvarBtn.disabled = false;
    }
  });

  const descartar = salvoRasc && h('div', { class: 'cartao aviso' },
    h('p', null, `Rascunho recuperado (${fmtDataHora(salvoRasc.em)}). Ainda não foi salvo na anamnese.`),
    h('button', { class: 'btn pequeno', type: 'button', onclick: async () => { await rasc.limpar(); replace(rotaAluno(a.id, `/anamnese/editar/${c.id}`)); } }, 'Descartar rascunho'));

  const content = h('div', { class: 'page' }, h('p', { class: 'nota', style: 'margin:0 0 12px' }, a.nome), descartar, form);
  if (c.id === 'anterior') content.append(secaoAnexos(a.id));
  return {
    title: c.titulo.length > 22 ? 'Editar anamnese' : c.titulo, back: voltar, tab: 'alunos', hideTabs: true, content,
    actions: [h('button', { class: 'txt-btn', type: 'button', onclick: () => form.requestSubmit() }, 'Salvar')],
  };
}

/* ---------- Anexos da anamnese anterior ---------- */
function secaoAnexos(alunoId) {
  const no = h('section');
  const desenhar = async () => {
    liberarUrls();
    const rec = await obter(alunoId);
    const entrada = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: async (e) => {
      const arqs = [...e.target.files];
      if (!arqs.length) return;
      try {
        const atual = await obter(alunoId);
        const agora = new Date().toISOString();
        const pares = [];
        for (const f of arqs) {
          const id = uid();
          atual.anexos.push({ id, nome: f.name || 'anexo', mime: f.type, tamanho: f.size });
          pares.push(['arquivos', { id, alunoId, tipo: 'anamnese', nome: f.name, mime: f.type, tamanho: f.size, blob: f }]);
        }
        atual.atualizadoEm = agora; atual.criadoEm ??= agora; atual.porSecao.anterior = agora;
        await db.putMany([...pares, ['anamneses', atual]]);
        toast(`${arqs.length} arquivo(s) anexado(s)`);
      } catch (err) {
        console.error(err);
        toast(err?.name === 'QuotaExceededError' ? 'Sem espaço no aparelho para este arquivo.' : 'Não foi possível anexar.', 'erro');
      }
      desenhar();
    } });
    const remover = (x) => h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remover ${x.nome}`, style: 'color:var(--danger)', onclick: async () => {
      const ok = await confirmar({ titulo: 'Remover anexo?', mensagem: x.nome, rotulo: 'Remover', perigo: true });
      if (!ok) return;
      const atual = await obter(alunoId);
      atual.anexos = atual.anexos.filter((y) => y.id !== x.id);
      atual.atualizadoEm = new Date().toISOString();
      await db.putMany([['anamneses', atual]]);
      await db.remove('arquivos', x.id);
      desenhar();
    } }, icon('trash', 20));
    no.replaceChildren(h('h3', { class: 'sec' }, 'Anexos (foto ou PDF da ficha)'),
      rec.anexos.length ? h('div', { class: 'grupo' }, ...rec.anexos.map((x) => linhaAnexo(x, remover(x)))) : h('p', { class: 'nota', style: 'margin:0 16px 12px' }, 'Nenhum anexo. Você pode fotografar a ficha em papel ou anexar um PDF.'),
      entrada, h('button', { class: 'btn block', type: 'button', onclick: () => entrada.click() }, icon('clip', 18), 'Anexar foto ou PDF'));
  };
  desenhar();
  return no;
}

export function register() {
  route('/alunos/:id/anamnese', viewAnamnese);
  route('/alunos/:id/anamnese/editar/:cat', viewEditar);
  registry.addProfileTab({ id: 'anamnese', label: 'Anamnese', order: 10, path: (id) => rotaAluno(id, '/anamnese') });
  registry.onAlunoDelete(async (id) => { await db.removePorAluno(['anamneses', 'arquivos'], id); await limparRascunhosAluno(id); });
}
