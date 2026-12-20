/* Agenda de atendimentos: horários por aluno, presença/falta, recorrência semanal e exportação para o Calendário (.ics). */
import { db, uid } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, back, replace } from '../core/router.js';
import { h, icon, hojeISO, fmtData, confirmar, toast, salvarArquivo } from '../core/ui.js';
import { campo, enc, inteiro, emTexto, rotaAluno, registroAusente } from '../core/forms.js';
import { paginaForm, dupla } from './periodizacao.js';
import { SERVICOS } from './financeiro.js';

export const STATUS_AG = { agendado: 'Agendado', realizado: 'Realizado', faltou: 'Faltou', cancelado: 'Cancelado' };
const CLS = { agendado: 'st-planejado', realizado: 'st-concluido', faltou: 'venc', cancelado: 'st-interrompido' };
export const addDias = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const segunda = (iso) => addDias(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7));
const diaSem = (iso, estilo = 'short') => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { weekday: estilo }).replace('.', '');
const minutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fimHora = (a) => { const m = minutos(a.hora) + (a.duracaoMin ?? 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const agora = () => new Date().toISOString();
const ordem = (x, y) => x.data.localeCompare(y.data) || x.hora.localeCompare(y.hora);
let diaSel = null;

/* ---------- Tela da agenda ---------- */
async function viewAgenda() {
  const [ags, alunos, treinos] = await Promise.all([db.getAll('agenda'), db.getAll('alunos'), db.getAll('treinos')]);
  const nomes = new Map(alunos.map((a) => [a.id, a.nome])), hoje = hojeISO(), dia = diaSel ?? hoje;
  const doDia = ags.filter((a) => a.data === dia).sort(ordem), ini = segunda(dia);
  const semana = Array.from({ length: 7 }, (_, i) => addDias(ini, i));
  const comTreino = new Set(treinos.filter((t) => t.status === 'finalizado').map((t) => `${t.alunoId}|${t.data}`));
  const ir = (n) => { diaSel = addDias(dia, n); replace(location.hash.slice(1)); };
  const mudar = async (a, status) => { await db.put('agenda', { ...a, status, atualizadoEm: agora() }); replace(location.hash.slice(1)); };
  const rotulo = new Date(`${dia}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const exportar = async () => {
    const lista = ags.filter((a) => a.status === 'agendado' && a.data >= hoje).sort(ordem);
    if (!lista.length) { toast('Nenhum atendimento futuro para exportar.', 'erro'); return; }
    const f = (d, hm) => `${d.replaceAll('-', '')}T${hm.replace(':', '')}00`, esc = (t) => t.replace(/[\\;,]/g, '\\$&');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Personal Trainer//PT-BR//', ...lista.flatMap((a) => ['BEGIN:VEVENT', `UID:${a.id}@personal-app`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART:${f(a.data, a.hora)}`, `DTEND:${f(a.data, fimHora(a))}`, `SUMMARY:${esc(`Atendimento — ${nomes.get(a.alunoId) ?? 'Aluno'}`)}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
    await salvarArquivo(new Blob([ics], { type: 'text/calendar' }), `agenda-${hoje}.ics`);
  };
  const linha = (a) => {
    const nome = nomes.get(a.alunoId) ?? 'Aluno removido', pendente = a.status === 'agendado' && a.data < hoje, treinou = comTreino.has(`${a.alunoId}|${a.data}`);
    const b = (txt, st, cls = '') => h('button', { class: `mini ${cls}`, type: 'button', onclick: () => mudar(a, st) }, txt);
    return h('div', { class: 'cartao ag' },
      h('div', { class: 'ag-topo' }, h('div', { class: 'ag-hora' }, a.hora, h('small', null, fimHora(a))),
        h('div', { class: 'row-main' }, h('a', { class: 'row-title', href: `#${rotaAluno(a.alunoId, '/treino')}` }, nome), h('div', { class: 'row-sub' }, `${SERVICOS[a.servico] ?? ''}${a.obs ? ` · ${a.obs}` : ''}`)),
        h('span', { class: `badge ${CLS[a.status]}` }, STATUS_AG[a.status])),
      (pendente || treinou) && a.status === 'agendado' && h('div', { class: 'nota', style: 'margin:6px 0 0' }, treinou ? 'Há treino finalizado deste aluno nesta data. Confirme a presença.' : 'Atendimento passado sem confirmação.'),
      h('div', { class: 'ag-acoes' },
        a.status !== 'realizado' && b('Presente', 'realizado', 'ok'), a.status !== 'faltou' && b('Faltou', 'faltou'), a.status !== 'cancelado' && b('Cancelar', 'cancelado'), a.status !== 'agendado' && b('Desfazer', 'agendado'),
        h('a', { class: 'mini', href: `#${rotaAluno(a.alunoId, '/treino')}` }, icon('play', 16), 'Treino'), h('a', { class: 'mini', href: '#/agenda/' + enc(a.id), 'aria-label': 'Editar atendimento' }, icon('pencil', 16))));
  };
  const feitos = doDia.filter((a) => a.status === 'realizado').length;
  return {
    title: 'Agenda', tab: 'agenda',
    content: h('div', { class: 'page' },
      h('div', { class: 'mes-nav' }, h('button', { class: 'btn', type: 'button', 'aria-label': 'Dia anterior', onclick: () => ir(-1) }, '‹'), h('div', { class: 'mes-nome', style: 'text-transform:capitalize' }, rotulo), h('button', { class: 'btn', type: 'button', 'aria-label': 'Próximo dia', onclick: () => ir(1) }, '›')),
      h('div', { class: 'semana' }, ...semana.map((d) => { const n = ags.filter((a) => a.data === d && a.status !== 'cancelado').length; return h('button', { class: `dia${d === dia ? ' sel' : ''}${d === hoje ? ' hoje' : ''}`, type: 'button', 'aria-label': fmtData(d), onclick: () => { diaSel = d; replace(location.hash.slice(1)); } }, h('span', null, diaSem(d).slice(0, 3)), h('b', null, Number(d.slice(8))), h('i', { class: n ? 'on' : '' })); })),
      h('div', { class: 'barra' }, h('a', { class: 'btn primary', href: '#/agenda/novo' }, icon('plus', 18), 'Agendar'), dia !== hoje && h('button', { class: 'btn', type: 'button', onclick: () => { diaSel = hoje; replace(location.hash.slice(1)); } }, 'Hoje'), h('button', { class: 'btn', type: 'button', onclick: exportar }, icon('calendar', 18), 'Exportar .ics')),
      doDia.length ? h('p', { class: 'nota', style: 'margin:0 0 8px' }, `${doDia.length} atendimento(s) · ${feitos} realizado(s)`) : h('div', { class: 'cartao vazio-card' }, h('p', null, 'Nenhum atendimento neste dia.')),
      ...doDia.map(linha),
      h('p', { class: 'nota' }, 'O arquivo .ics leva nomes e horários para o Calendário do iPhone, que pode sincronizar com a sua conta. O app não envia lembretes automáticos aos alunos.')),
  };
}

/* ---------- Formulário ---------- */
async function viewForm({ params }) {
  const editando = params.id != null, [ags, alunos] = await Promise.all([db.getAll('agenda'), db.getAll('alunos')]);
  const base = editando ? ags.find((a) => a.id === params.id) : null;
  if (editando && !base) return registroAusente('/agenda');
  const lista = alunos.filter((a) => a.status !== 'inativo' || a.id === base?.alunoId).sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR', { sensitivity: 'base' }));
  if (!lista.length) return { title: 'Agendar', back: '/agenda', tab: 'agenda', content: h('div', { class: 'page' }, h('p', { class: 'nota' }, 'Cadastre um aluno ativo para agendar.')) };
  const nomes = new Map(alunos.map((a) => [a.id, a.nome]));
  const defs = [{ k: 'alunoId', rot: 'Aluno *', tipo: 'sel', opcoes: lista.map((a) => [a.id, a.nome]), vazio: 'Selecione…' }, { k: 'data', rot: 'Data *', tipo: 'data' }, { k: 'hora', rot: 'Horário *', tipo: 'hora' },
    { k: 'duracaoMin', rot: 'Duração (min)', tipo: 'int' }, { k: 'servico', rot: 'Atendimento', tipo: 'sel', opcoes: Object.entries(SERVICOS) },
    ...(editando ? [] : [{ k: 'semanas', rot: 'Repetir toda semana por', tipo: 'int', ph: '1', dica: 'Número de semanas (1 = só uma vez).' }]), { k: 'obs', rot: 'Observação', tipo: 'texto', max: 100 }];
  const excluir = async () => {
    if (!(await confirmar({ titulo: 'Excluir atendimento?', mensagem: `${nomes.get(base.alunoId) ?? 'Aluno'} — ${fmtData(base.data)} às ${base.hora}. Só este atendimento será apagado.`, rotulo: 'Excluir', perigo: true }))) return;
    await db.remove('agenda', base.id); toast('Atendimento excluído'); replace('/agenda', true);
  };
  return paginaForm({
    title: editando ? 'Editar atendimento' : 'Agendar', voltar: '/agenda', defs,
    valores: { alunoId: base?.alunoId ?? params.aid ?? '', data: base?.data ?? diaSel ?? hojeISO(), hora: base?.hora ?? '', duracaoMin: String(base?.duracaoMin ?? 60), servico: base?.servico ?? 'presencial', semanas: '1', obs: base?.obs ?? '' },
    layout: (n) => [n.alunoId, dupla(n.data, n.hora), dupla(n.duracaoMin, n.servico), n.semanas, n.obs],
    validar: (v) => {
      if (!v.alunoId) return ['alunoId', 'Selecione o aluno.'];
      if (!dataOk(v.data)) return ['data', 'Informe uma data válida.'];
      if (!/^\d{2}:\d{2}$/.test(v.hora)) return ['hora', 'Informe o horário.'];
      const du = inteiro(v.duracaoMin || '60', 5, 300); if (Number.isNaN(du)) return ['duracaoMin', 'Use de 5 a 300 minutos.'];
      if (v.semanas !== undefined && Number.isNaN(inteiro(v.semanas || '1', 1, 52))) return ['semanas', 'Use de 1 a 52.'];
      return null;
    },
    salvar: async (v) => {
      const du = inteiro(v.duracaoMin || '60', 5, 300) ?? 60, n = v.semanas === undefined ? 1 : inteiro(v.semanas || '1', 1, 52) ?? 1;
      const novas = Array.from({ length: n }, (_, i) => ({ data: addDias(v.data, 7 * i) }));
      const choque = novas.map((x) => ags.find((o) => o.id !== base?.id && o.data === x.data && o.status !== 'cancelado' && minutos(o.hora) < minutos(v.hora) + du && minutos(v.hora) < minutos(o.hora) + (o.duracaoMin ?? 60))).find(Boolean);
      if (choque && !(await confirmar({ titulo: 'Horário já ocupado', mensagem: `${nomes.get(choque.alunoId) ?? 'Outro aluno'} tem atendimento em ${fmtData(choque.data)} às ${choque.hora}. Agendar mesmo assim?`, rotulo: 'Agendar' }))) return 'cancelado';
      const comum = { alunoId: v.alunoId, hora: v.hora, duracaoMin: du, servico: v.servico, obs: v.obs };
      if (editando) await db.put('agenda', { ...base, ...comum, data: v.data, atualizadoEm: agora() });
      else { const serieId = n > 1 ? uid() : null; await db.putMany(novas.map((x) => ['agenda', { ...comum, id: uid(), data: x.data, status: 'agendado', serieId, criadoEm: agora(), atualizadoEm: agora() }])); }
      diaSel = v.data; toast(n > 1 ? `${n} atendimentos agendados` : 'Atendimento salvo'); back('/agenda');
    },
    depois: editando ? [h('button', { class: 'btn block perigo', type: 'button', style: 'margin-top:12px', onclick: excluir }, 'Excluir atendimento')] : [],
  }).pagina;
}

/* ---------- Resumo no perfil do aluno ---------- */
async function secaoAluno(a) {
  const prox = (await db.porIndice('agenda', 'alunoId', a.id)).filter((x) => x.status === 'agendado' && x.data >= hojeISO()).sort(ordem).slice(0, 3);
  return h('section', { class: 'cartao' }, h('h3', { class: 'sec', style: 'margin:0 0 6px' }, 'Próximos atendimentos'),
    prox.length ? h('div', null, ...prox.map((x) => h('a', { class: 'row', href: `#/agenda/${enc(x.id)}` }, h('div', { class: 'row-main' }, h('div', { class: 'row-title' }, `${diaSem(x.data)}, ${fmtData(x.data)} às ${x.hora}`), h('div', { class: 'row-sub' }, SERVICOS[x.servico] ?? ''))))) : h('p', { class: 'nota', style: 'margin:0 0 8px' }, 'Nenhum atendimento agendado.'),
    h('a', { class: 'btn pequeno', href: `#/agenda/novo/${enc(a.id)}` }, icon('plus', 16), 'Agendar'));
}

export function register() {
  route('/agenda', viewAgenda);
  route('/agenda/novo', viewForm);
  route('/agenda/novo/:aid', viewForm);
  route('/agenda/:id', viewForm);
  registry.addTab({ id: 'agenda', label: 'Agenda', icon: 'calendar', path: '/agenda', order: 15 });
  registry.addProfileSection({ id: 'agenda', order: 20, render: secaoAluno });
  registry.onAlunoDelete((id) => db.removePorAluno(['agenda'], id));
}
