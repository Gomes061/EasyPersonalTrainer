import { start } from './core/router.js';
import { protegerArmazenamento } from './core/db.js';
import { toast } from './core/ui.js';
import * as dashboard from './modules/dashboard.js';
import * as alunos from './modules/alunos.js';
import * as ajustes from './modules/ajustes.js';
import * as consentimento from './modules/consentimento.js';
import * as anamnese from './modules/anamnese.js';
import * as avaliacoes from './modules/avaliacoes.js';
import * as midia from './modules/midia.js';
import * as periodizacao from './modules/periodizacao.js';
import * as ciclos from './modules/ciclos.js';
import * as treino from './modules/treino.js';
import * as historico from './modules/historico.js';
import * as evolucao from './modules/evolucao.js';
import * as financeiro from './modules/financeiro.js';
import * as relatorios from './modules/relatorios.js';
import * as agenda from './modules/agenda.js';
import * as atencao from './modules/atencao.js';
import { iniciarBloqueio } from './core/seguranca.js';

// Nova funcionalidade: crie js/modules/<nome>.js (com register()) e acrescente-o aqui.
[dashboard, alunos, consentimento, anamnese, avaliacoes, midia, periodizacao, ciclos, treino, historico, evolucao, agenda, atencao, financeiro, relatorios, ajustes].forEach((m) => m.register());

iniciarBloqueio().catch(console.error).finally(() => start().catch(console.error)); // PIN (se ativado) antes de mostrar qualquer dado
protegerArmazenamento(); // pede ao sistema para não apagar os dados (melhor esforço)

if ('serviceWorker' in navigator) {
  const jaControlado = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker:', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaControlado) toast('Nova versão instalada. Feche e reabra o app para usá-la.');
  });
}
