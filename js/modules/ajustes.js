import { APP } from '../core/config.js';
import { exportarBackupZip, lerBackup, restaurarBackup, contarRegistros, armazenamento, protegerArmazenamento, getMeta, setMeta, versaoDoBanco } from '../core/db.js';
import { registry } from '../core/registry.js';
import { route, replace } from '../core/router.js';
import { h, icon, hojeISO, fmtDataHora, diasDesde, confirmar, salvarArquivo, toast } from '../core/ui.js';

const META_BACKUP = '_ultimoBackup'; // "_" = estado do aparelho, fora do backup
const NOMES = { alunos: 'Alunos', anamneses: 'Anamneses', consentimentos: 'Consentimentos', avaliacoes: 'Avaliações físicas', testes: 'Testes funcionais', midias: 'Fotos e vídeos', arquivos: 'Arquivos guardados', planejamentos: 'Planejamentos', ciclos: 'Ciclos', sessoes: 'Sessões planejadas', prescricoes: 'Exercícios planejados', treinos: 'Treinos realizados', treinoExercicios: 'Exercícios registrados', series: 'Séries registradas' }; // próximos módulos acrescentam seus nomes aqui

const emModoApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const linha = (rot, val) => h('div', { class: 'linha' }, h('span', { class: 'rot' }, rot), h('span', { class: 'val' }, val));
const tamanho = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);

async function exportar(btn) {
  btn.disabled = true;
  try {
    btn.textContent = 'Gerando backup…';
    const blob = await exportarBackupZip();
    const r = await salvarArquivo(blob, `backup-personal-${hojeISO()}.zip`);
    if (r === 'cancelado') return;
    await setMeta(META_BACKUP, new Date().toISOString());
    toast(r === 'baixado' ? 'Backup baixado' : 'Backup exportado');
    replace('/ajustes');
  } catch (e) {
    console.error(e);
    toast('Não foi possível gerar o backup.', 'erro');
  } finally { btn.disabled = false; btn.replaceChildren(icon('share', 20), 'Exportar backup'); }
}

async function restaurar(arquivo) {
  if (!arquivo) return;
  let lido;
  try { lido = await lerBackup(arquivo); } catch (e) { toast(e.message || 'Arquivo inválido: não é um backup.', 'erro'); return; }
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
  const [ultimo, totais, mem, versaoBanco] = await Promise.all([getMeta(META_BACKUP), contarRegistros(), armazenamento(), versaoDoBanco()]);
  const btnExportar = h('button', { class: 'btn primary block', type: 'button', onclick: (e) => exportar(e.currentTarget) }, icon('share', 20), 'Exportar backup');
  const arquivo = h('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', hidden: true, onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; await restaurar(f); } });
  const btnRestaurar = h('button', { class: 'btn block', type: 'button', onclick: () => arquivo.click() }, icon('download', 20), 'Restaurar de um arquivo');

  const registros = Object.entries(totais).map(([s, n]) => linha(NOMES[s] ?? s, String(n)));
  const armaz = [
    linha('Protegido contra limpeza', !mem.suportado ? 'Indisponível' : mem.persistente ? 'Sim' : 'Não'),
    mem.usado != null && linha('Espaço usado', tamanho(mem.usado)),
  ].filter(Boolean);

  const content = h('div', { class: 'page' },
    h('h3', { class: 'sec' }, 'Backup'),
    h('div', { class: 'grupo' }, linha('Último backup', ultimo ? `${fmtDataHora(ultimo)}${diasDesde(ultimo) >= 1 ? ` (há ${diasDesde(ultimo)} dias)` : ''}` : 'Nunca'), ...registros),
    h('div', { class: 'pilha' }, btnExportar, btnRestaurar, arquivo),
    h('p', { class: 'nota' }, 'Seus dados ficam só neste aparelho. O backup (.zip) inclui cadastros, anamneses, avaliações, fotos e vídeos. Guarde o arquivo no app Arquivos (iCloud Drive) e exporte com frequência. Atenção: o arquivo contém dados de saúde e imagens sem criptografia; guarde-o em local seguro e não o compartilhe.'),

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
