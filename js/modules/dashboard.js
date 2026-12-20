import { registry } from '../core/registry.js';
import { route } from '../core/router.js';
import { h, icon } from '../core/ui.js';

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

// Botão "+" flutuante: criar qualquer coisa em 2 toques, de qualquer tela
function botaoFlutuante() {
  const it = [['users', 'Novo aluno', '#/alunos/novo'], ['calendar', 'Agendar aula', '#/agenda/novo'], ['dollar', 'Nova receita', '#/financeiro/receita/nova'], ['clipboard', 'Nova despesa', '#/financeiro/despesa/nova']];
  const menu = h('div', { class: 'fab-menu', hidden: true }, ...it.map(([ic, t, href]) => h('a', { href }, icon(ic, 20), t)));
  const fundo = h('div', { class: 'fab-fundo', hidden: true });
  const btn = h('button', { class: 'fab', type: 'button', 'aria-label': 'Criar novo', 'aria-expanded': 'false' }, icon('plus', 28));
  const alterna = (v) => { menu.hidden = fundo.hidden = !v; btn.setAttribute('aria-expanded', String(v)); btn.classList.toggle('aberto', v); };
  btn.onclick = () => alterna(menu.hidden);
  fundo.onclick = () => alterna(false);
  menu.onclick = () => alterna(false);
  addEventListener('hashchange', () => alterna(false));
  document.getElementById('app').append(fundo, menu, btn);
}

export function register() {
  botaoFlutuante();
  route('/', viewDashboard);
  registry.addTab({ id: 'inicio', label: 'Início', icon: 'home', path: '/', order: 10 });
}
