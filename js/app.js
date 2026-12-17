import { start } from './core/router.js';
import { protegerArmazenamento } from './core/db.js';
import { toast } from './core/ui.js';
import * as dashboard from './modules/dashboard.js';
import * as alunos from './modules/alunos.js';
import * as ajustes from './modules/ajustes.js';

// Nova funcionalidade: crie js/modules/<nome>.js (com register()) e acrescente-o aqui.
[dashboard, alunos, ajustes].forEach((m) => m.register());

start().catch(console.error);
protegerArmazenamento(); // pede ao sistema para não apagar os dados (melhor esforço)

if ('serviceWorker' in navigator) {
  const jaControlado = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker:', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (jaControlado) toast('Nova versão instalada. Feche e reabra o app para usá-la.');
  });
}
