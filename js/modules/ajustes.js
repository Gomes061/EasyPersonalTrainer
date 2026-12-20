import { APP } from '../core/config.js';
import { exportarBackupZip, lerBackup, restaurarBackup, contarRegistros, armazenamento, protegerArmazenamento, getMeta, setMeta, versaoDoBanco } from '../core/db.js';
import { registry } from '../core/registry.js';
import { temPin, definirPin, removerPin, conferirPin, pinValido, pedir, cifrar, decifrar, ehCifrado, apagarTudo } from '../core/seguranca.js';
import { route, replace } from '../core/router.js';
import { h, icon, hojeISO, fmtDataHora, diasDesde, confirmar, salvarArquivo, toast } from '../core/ui.js';
import { campo } from '../core/forms.js';

const META_BACKUP = '_ultimoBackup'; // "_" = estado do aparelho, fora do backup
const NOMES = { alunos: 'Alunos', anamneses: 'Anamneses', consentimentos: 'Consentimentos', avaliacoes: 'Avaliações físicas', testes: 'Testes funcionais', midias: 'Fotos e vídeos', arquivos: 'Arquivos guardados', planejamentos: 'Planejamentos', ciclos: 'Ciclos', sessoes: 'Sessões planejadas', prescricoes: 'Exercícios planejados', treinos: 'Treinos realizados', treinoExercicios: 'Exercícios registrados', series: 'Séries registradas', financeiro: 'Lançamentos financeiros', agenda: 'Agendamentos' }; // próximos módulos acrescentam seus nomes aqui

const emModoApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const linha = (rot, val) => h('div', { class: 'linha' }, h('span', { class: 'rot' }, rot), h('span', { class: 'val' }, val));
const tamanho = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);

async function exportar(btn, protegido = false) {
  let senha = null;
  if (protegido) {
    const r = await pedir({ titulo: 'Backup criptografado', mensagem: 'Crie uma senha para o arquivo (mínimo 6 caracteres). Guarde-a: sem ela o backup NÃO pode ser aberto, nem por mim.', campos: [
      { id: 's', rot: 'Senha do backup', validar: (v) => (v.length < 6 ? 'Use pelo menos 6 caracteres.' : '') }, { id: 'c', rot: 'Repita a senha', validar: (v, t) => (v !== t.s ? 'As senhas não conferem.' : '') }], rotulo: 'Gerar backup' });
    if (!r) return;
    senha = r.s;
  }
  const rotulo = btn.textContent; btn.disabled = true;
  try {
    btn.textContent = 'Gerando backup…';
    const zip = await exportarBackupZip();
    const r = senha ? await salvarArquivo(await cifrar(zip, senha), `backup-personal-${hojeISO()}.ptbak`) : await salvarArquivo(zip, `backup-personal-${hojeISO()}.zip`);
    if (r === 'cancelado') return;
    await setMeta(META_BACKUP, new Date().toISOString());
    toast(r === 'baixado' ? 'Backup baixado' : 'Backup exportado');
    replace('/ajustes');
  } catch (e) {
    console.error(e);
    toast('Não foi possível gerar o backup.', 'erro');
  } finally { btn.disabled = false; btn.replaceChildren(icon('share', 20), rotulo); }
}

async function restaurar(arquivo) {
  if (!arquivo) return;
  let lido;
  try {
    if (await ehCifrado(arquivo)) {
      const r = await pedir({ titulo: 'Backup criptografado', mensagem: 'Informe a senha deste backup.', campos: [{ id: 's', rot: 'Senha do backup', validar: (v) => (v ? '' : 'Informe a senha.') }], rotulo: 'Abrir' });
      if (!r) return;
      arquivo = await decifrar(arquivo, r.s);
    }
    lido = await lerBackup(arquivo);
  } catch (e) { toast(e.message || 'Arquivo inválido: não é um backup.', 'erro'); return; }
  const { backup, blobs } = lido;
  const quando = backup?.exportadoEm ? ` de ${fmtDataHora(backup.exportadoEm)}` : '';
  const ok = await confirmar({
    titulo: 'Restaurar este backup?',
    mensagem: `Os dados atuais deste aparelho serão substituídos pelos do backup${quando}.`,
    rotulo: 'Restaurar', perigo: true,
  });
  if (!ok) return;
  try {
    await restaurarBackup(backup, blobs);
    toast('Backup restaurado');
    replace('/ajustes', true);
  } catch (e) {
    toast(e.message || 'Não foi possível restaurar.', 'erro');
  }
}

async function viewAjustes() {
  const [ultimo, totais, mem, versaoBanco, pin] = await Promise.all([getMeta(META_BACKUP), contarRegistros(), armazenamento(), versaoDoBanco(), temPin()]);
  const prof = (await getMeta('profissional')) ?? {};
  const nomeProf = h('input', { type: 'text', maxlength: 80, value: prof.nome ?? '', placeholder: 'Nome completo' }), crefProf = h('input', { type: 'text', maxlength: 20, value: prof.cref ?? '', placeholder: '000000-G/UF' });
  const pinCampo = (id, rot) => ({ id, rot, modo: 'numeric', max: 8, validar: (v) => (pinValido(v) ? '' : 'Use de 4 a 8 números.') });
  const alterarPin = async () => {
    if (pin) { const a = await pedir({ titulo: 'PIN atual', campos: [{ id: 'a', rot: 'PIN atual', modo: 'numeric', max: 8 }], rotulo: 'Continuar' }); if (!a) return; if (!(await conferirPin(a.a))) { toast('PIN incorreto.', 'erro'); return; } }
    const r = await pedir({ titulo: pin ? 'Novo PIN' : 'Criar PIN', mensagem: 'De 4 a 8 números. Sem o PIN só é possível abrir o app apagando os dados e restaurando um backup: faça um backup antes.', campos: [{ ...pinCampo('p', 'PIN'), }, { ...pinCampo('c', 'Repita o PIN'), validar: (v, t) => (v !== t.p ? 'Os PINs não conferem.' : pinValido(v) ? '' : 'Use de 4 a 8 números.') }], rotulo: 'Salvar PIN' });
    if (!r) return; await definirPin(r.p); toast('PIN ativado'); replace('/ajustes');
  };
  const desativarPin = async () => {
    const a = await pedir({ titulo: 'Desativar PIN', campos: [{ id: 'a', rot: 'PIN atual', modo: 'numeric', max: 8 }], rotulo: 'Desativar', perigo: true }); if (!a) return;
    if (!(await conferirPin(a.a))) { toast('PIN incorreto.', 'erro'); return; } await removerPin(); toast('PIN desativado'); replace('/ajustes');
  };
  const apagar = async () => {
    if (!(await confirmar({ titulo: 'Apagar todos os dados?', mensagem: 'Alunos, avaliações, treinos, financeiro, fotos e vídeos serão apagados definitivamente deste aparelho. Exporte um backup antes.', rotulo: 'Continuar', perigo: true }))) return;
    const r = await pedir({ titulo: 'Confirmação final', mensagem: 'Digite APAGAR para confirmar.', campos: [{ id: 't', rot: 'APAGAR', tipo: 'text', validar: (v) => (v.trim().toUpperCase() === 'APAGAR' ? '' : 'Digite APAGAR.') }], rotulo: 'Apagar tudo', perigo: true });
    if (!r) return; await apagarTudo(); toast('Dados apagados'); replace('/ajustes', true);
  };
  const btnExportar = h('button', { class: 'btn primary block', type: 'button', onclick: (e) => exportar(e.currentTarget) }, icon('share', 20), 'Exportar backup');
  const arquivo = h('input', { type: 'file', accept: '.zip,.json,.ptbak,application/zip,application/json,application/octet-stream', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; await restaurar(f); } });
  const btnCifrado = h('button', { class: 'btn block', type: 'button', onclick: (e) => exportar(e.currentTarget, true) }, icon('lock', 20), 'Exportar backup criptografado');
  const btnRestaurar = h('button', { class: 'btn block', type: 'button', onclick: () => arquivo.click() }, icon('download', 20), 'Restaurar de um arquivo');

  const registros = Object.entries(totais).map(([s, n]) => linha(NOMES[s] ?? s, String(n)));
  const armaz = [
    linha('Protegido contra limpeza', !mem.suportado ? 'Indisponível' : mem.persistente ? 'Sim' : 'Não'),
    mem.usado != null && linha('Espaço usado', tamanho(mem.usado)),
  ].filter(Boolean);

  const content = h('div', { class: 'page' },
    h('h3', { class: 'sec' }, 'Backup'),
    h('div', { class: 'grupo' }, linha('Último backup', ultimo ? `${fmtDataHora(ultimo)}${diasDesde(ultimo) >= 1 ? ` (há ${diasDesde(ultimo)} dias)` : ''}` : 'Nunca'), ...registros),
    h('div', { class: 'pilha' }, btnExportar, btnCifrado, btnRestaurar, arquivo),
    h('p', { class: 'nota' }, 'Seus dados ficam só neste aparelho. O backup inclui cadastros, anamneses, avaliações, treinos, financeiro, fotos e vídeos. Guarde o arquivo no app Arquivos (iCloud Drive) e exporte com frequência (recomendado: semanalmente e antes de atualizar o app). O backup comum (.zip) NÃO é criptografado e contém dados de saúde; prefira o criptografado (.ptbak), protegido por senha.'),

    h('h3', { class: 'sec' }, 'Profissional'),
    h('div', { class: 'cartao' }, h('p', { class: 'nota', style: 'margin:0 0 8px' }, 'Aparece no cabeçalho dos relatórios.'), campo('Seu nome', nomeProf), campo('CREF', crefProf),
      h('button', { class: 'btn block', type: 'button', onclick: async () => { await setMeta('profissional', { nome: nomeProf.value.trim(), cref: crefProf.value.trim() }); toast('Dados salvos'); } }, 'Salvar')),
    h('h3', { class: 'sec' }, 'Segurança e privacidade'),
    h('div', { class: 'grupo' }, linha('Bloqueio por PIN', pin ? 'Ativado' : 'Desativado')),
    h('div', { class: 'pilha' }, h('button', { class: 'btn block', type: 'button', onclick: alterarPin }, icon('lock', 20), pin ? 'Alterar PIN' : 'Ativar bloqueio por PIN'), pin && h('button', { class: 'btn block', type: 'button', onclick: desativarPin }, 'Desativar PIN'),
      h('button', { class: 'btn block perigo', type: 'button', onclick: apagar }, icon('trash', 20), 'Apagar todos os dados deste aparelho')),
    h('div', { class: 'cartao texto' }, 'Privacidade (LGPD): todos os dados ficam somente neste aparelho; o app não usa contas, rastreadores nem serviços externos e não envia dados a ninguém. Você é o controlador dos dados dos seus alunos: mantenha o consentimento deles registrado, colete só o necessário e atenda pedidos de acesso, correção ou exclusão (exclua o aluno no perfil dele). O PIN bloqueia o acesso ao app (e oculta a tela ao trocar de aplicativo), mas os dados armazenados não são criptografados pelo sistema: mantenha o iPhone com senha e use o backup criptografado.'),

    h('h3', { class: 'sec' }, 'Armazenamento'),
    h('div', { class: 'grupo' }, ...armaz),
    mem.suportado && !mem.persistente && mem.podePedir && h('div', { class: 'pilha' },
      h('button', { class: 'btn block', type: 'button', onclick: async () => { toast((await protegerArmazenamento()) ? 'Armazenamento protegido' : 'O sistema não concedeu a proteção'); replace('/ajustes'); } }, icon('plus', 20), 'Solicitar proteção dos dados')),
    h('p', { class: 'nota' }, 'O iOS pode limpar dados de sites em situações como pouco espaço no aparelho. Os backups protegem você disso.'),

    h('h3', { class: 'sec' }, 'Sobre'),
    h('div', { class: 'grupo' },
      linha('Versão do app', APP.versao), linha('Banco de dados', `v${versaoBanco}`),
      linha('Aberto como', emModoApp() ? 'App instalado' : 'Navegador')),
    !emModoApp() && h('p', { class: 'nota' }, 'Atenção: os dados do navegador e os do app instalado na Tela de Início são separados. Use sempre o app instalado.'));

  return { title: 'Ajustes', tab: 'ajustes', content };
}

async function widgetBackup() {
  const total = Object.values(await contarRegistros()).reduce((a, b) => a + b, 0);
  if (!total) return null;
  const ultimo = await getMeta(META_BACKUP);
  const dias = ultimo ? diasDesde(ultimo) : null;
  if (dias !== null && dias < 7) return null;
  return h('section', { class: 'cartao aviso' },
    h('p', { class: 'vazio-titulo' }, 'Faça um backup dos seus dados'),
    h('p', null, ultimo ? `Seu último backup foi há ${dias} dias.` : 'Você ainda não fez nenhum backup.'),
    h('a', { class: 'btn primary', href: '#/ajustes' }, 'Abrir backup'));
}

export function register() {
  route('/ajustes', viewAjustes);
  registry.addTab({ id: 'ajustes', label: 'Ajustes', icon: 'settings', path: '/ajustes', order: 90 });
  registry.addDashboardWidget({ id: 'backup', order: 5, render: widgetBackup });
}
