import { registry } from '../core/registry.js';
import { route } from '../core/router.js';
import { h } from '../core/ui.js';

// A tela inicial só monta os cartões que os módulos registraram (registry.addDashboardWidget).
async function viewDashboard() {
  const hora = new Date().getHours();
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite';
  const data = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  const cartoes = await Promise.all(registry.dashboardWidgets().map(async (w) => {
    try { return await w.render(); } catch (e) { console.error(`Widget "${w.id}":`, e); return null; }
  }));

  return {
    title: 'Início',
    tab: 'inicio',
    content: h('div', { class: 'page' },
      h('header', { class: 'saudacao' }, h('h2', null, saudacao), h('p', null, data.charAt(0).toUpperCase() + data.slice(1))),
      ...cartoes.filter(Boolean)),
  };
}

export function register() {
  route('/', viewDashboard);
  registry.addTab({ id: 'inicio', label: 'Início', icon: 'home', path: '/', order: 10 });
}
