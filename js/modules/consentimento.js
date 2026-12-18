/* Registro de consentimento (LGPD): dados de saúde e uso de imagem. Guardado por aluno. */
import { db } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route } from '../core/router.js';
import { h, icon, hojeISO, fmtData, confirmar, toast } from '../core/ui.js';
import { campo, seletor, rotaAluno, buscarAluno, alunoAusente } from '../core/forms.js';

export const FORMAS = ['Termo assinado em papel', 'Autorização escrita (mensagem ou documento)', 'Autorização verbal'];
const TIPOS = {
  saude: { titulo: 'Dados de saúde', texto: 'Anamnese, avaliações e testes contêm dados pessoais sensíveis. Registre que o aluno foi informado sobre o uso e autorizou.' },
  imagem: { titulo: 'Fotos e vídeos', texto: 'Autorização específica para registrar e guardar imagens do aluno. Sem ela, o app não permite adicionar fotos ou vídeos.' },
};

export async function obterConsentimento(alunoId) {
  return (await db.get('consentimentos', alunoId)) ?? { id: alunoId, alunoId, saude: null, imagem: null };
}
export const ativo = (c, tipo) => !!c?.[tipo] && !c[tipo].revogadoEm;

async function gravar(alunoId, tipo, valor) {
  const c = await obterConsentimento(alunoId);
  c[tipo] = valor;
  c.atualizadoEm = new Date().toISOString();
  await db.put('consentimentos', c);
}

function bloco(a, c, tipo) {
  const info = TIPOS[tipo];
  const reg = c[tipo];
  const no = h('section');
  const redesenhar = async () => no.replaceWith(bloco(a, await obterConsentimento(a.id), tipo));

  const f = {
    data: h('input', { id: `${tipo}-data`, type: 'date', max: hojeISO(), value: reg?.data ?? hojeISO() }),
    forma: seletor(`${tipo}-forma`, FORMAS, reg?.forma ?? FORMAS[0], 'Selecione'),
    obs: h('textarea', { id: `${tipo}-obs`, rows: 2, value: reg?.obs ?? '', placeholder: 'Opcional' }),
  };
  const salvar = h('button', { class: 'btn primary block', type: 'button', onclick: async () => {
    if (!f.data.value || f.data.value > hojeISO()) { toast('Informe uma data válida.', 'erro'); return; }
    if (!f.forma.value) { toast('Informe como a autorização foi dada.', 'erro'); return; }
    await gravar(a.id, tipo, { data: f.data.value, forma: f.forma.value, obs: f.obs.value.trim() });
    toast('Autorização registrada');
    redesenhar();
  } }, reg && !reg.revogadoEm ? 'Salvar alterações' : 'Registrar autorização');

  const revogar = reg && !reg.revogadoEm && h('button', { class: 'btn block perigo', type: 'button', onclick: async () => {
    const ok = await confirmar({
      titulo: 'Revogar autorização?',
      mensagem: tipo === 'imagem' ? 'Novas fotos e vídeos ficarão bloqueados. O que já foi salvo continua no app — exclua na aba Mídia se o aluno pedir.' : 'O registro ficará como revogado. Os dados já salvos continuam no app.',
      rotulo: 'Revogar', perigo: true,
    });
    if (!ok) return;
    await gravar(a.id, tipo, { ...reg, revogadoEm: new Date().toISOString() });
    toast('Autorização revogada');
    redesenhar();
  } }, 'Revogar autorização');

  no.append(
    h('h3', { class: 'sec' }, info.titulo),
    h('div', { class: 'cartao' },
      h('p', null, info.texto),
      reg && h('p', null, reg.revogadoEm
        ? h('span', { class: 'badge' }, `Revogada em ${fmtData(reg.revogadoEm.slice(0, 10))}`)
        : h('span', { class: 'badge ativo' }, `Autorizado em ${fmtData(reg.data)}`)),
      campo('Data da autorização', f.data), campo('Como foi dada', f.forma), campo('Observações', f.obs),
      h('div', { class: 'pilha' }, salvar, revogar)));
  return no;
}

async function viewConsentimento({ params }) {
  const a = await buscarAluno(params.id);
  if (!a) return alunoAusente();
  const c = await obterConsentimento(a.id);
  return {
    title: 'Consentimento', back: rotaAluno(a.id), tab: 'alunos', hideTabs: true,
    content: h('div', { class: 'page' },
      h('p', { class: 'nota', style: 'margin:0 0 0' }, `${a.nome}. Este registro fica só neste aparelho e entra no backup.`),
      bloco(a, c, 'saude'), bloco(a, c, 'imagem')),
  };
}

async function cartaoPerfil(a) {
  const c = await obterConsentimento(a.id);
  const sub = (t) => (ativo(c, t) ? `Autorizado em ${fmtData(c[t].data)}` : c[t]?.revogadoEm ? 'Revogado' : 'Não registrado');
  return h('section', null, h('h3', { class: 'sec' }, 'Consentimento (LGPD)'),
    h('div', { class: 'grupo' }, h('a', { class: 'row', href: `#${rotaAluno(a.id, '/consentimento')}` },
      icon('clipboard', 22),
      h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, 'Dados de saúde e imagem'),
        h('div', { class: 'row-sub' }, `Saúde: ${sub('saude')} · Imagem: ${sub('imagem')}`)),
      h('span', { class: 'chev' }, icon('chevron', 20)))));
}

export function register() {
  route('/alunos/:id/consentimento', viewConsentimento);
  registry.addProfileSection({ id: 'consentimento', order: 90, render: cartaoPerfil });
  registry.onAlunoDelete((id) => db.removePorAluno(['consentimentos'], id));
}
