import { APP } from './config.js';
import { registry } from './registry.js';
import { $, h, icon } from './ui.js';

/* Roteador por hash (#/caminho). Cada rota devolve uma "página":
   { title, content, back?, actions?, tab?, hideTabs? } */

const rotas = [];
const memoriaScroll = new Map();
let exibido = ''; // caminho que está realmente na tela
let ticket = 0;   // descarta renderizações atrasadas

export function route(padrao, handler) {
  const chaves = [];
  const re = new RegExp(`^${padrao.replace(/:(\w+)/g, (_, k) => { chaves.push(k); return '([^/]+)'; })}/?$`);
  rotas.push({ re, chaves, handler });
}

const caminho = () => location.hash.slice(1) || '/';
const decodificar = (s) => { try { return decodeURIComponent(s); } catch { return null; } };

export function go(path) { history.pushState({ nav: 1 }, '', `#${path}`); return render(); }
export function replace(path, topo = false) { history.replaceState(history.state, '', `#${path}`); return render(topo); }
// Volta no histórico do app; se a página foi aberta direto, vai para "fallback".
export function back(fallback = '/') { return history.state?.nav ? history.back() : replace(fallback); }

const aviso = (titulo, msg) => ({
  title: titulo,
  content: h('div', { class: 'page vazio' },
    h('p', { class: 'vazio-titulo' }, titulo), h('p', null, msg),
    h('a', { class: 'btn', href: '#/', dataset: { replace: '' } }, 'Ir para o início')),
});

async function render(topo = false) {
  const view = $('#view');
  const meu = ++ticket;
  if (exibido) memoriaScroll.set(exibido, view.scrollTop);
  const path = caminho();
  let pagina;
  try {
    const achou = rotas.map((r) => [r, r.re.exec(path)]).find(([, m]) => m);
    const valores = achou?.[1].slice(1).map(decodificar);
    if (!achou || valores.includes(null)) pagina = aviso('Página não encontrada', 'O endereço que você abriu não existe.');
    else {
      const [r] = achou;
      pagina = await r.handler({ params: Object.fromEntries(r.chaves.map((k, i) => [k, valores[i]])), path });
    }
  } catch (err) {
    console.error(err);
    pagina = aviso('Algo deu errado', err?.message ?? 'Erro inesperado.');
  }
  if (meu !== ticket) return;
  aplicar(pagina);
  exibido = path;
  view.scrollTop = topo ? 0 : memoriaScroll.get(path) ?? 0;
}

function aplicar(p) {
  $('#title').textContent = p.title ?? '';
  document.title = p.title ? `${p.title} · ${APP.nome}` : APP.nome;
  const voltar = $('#back');
  voltar.hidden = !p.back;
  voltar.onclick = () => back(p.back);
  $('#actions').replaceChildren(...(p.actions ?? []));
  $('#app').classList.toggle('sem-tabs', !!p.hideTabs);
  for (const a of document.querySelectorAll('#tabbar .tab')) {
    if (a.dataset.tab === p.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('#view').replaceChildren(p.content);
}

export function start() {
  $('#tabbar').replaceChildren(...registry.tabs().map((t) =>
    h('a', { class: 'tab', href: `#${t.path}`, dataset: { tab: t.id, replace: '' } }, icon(t.icon, 24), h('span', null, t.label))));
  $('#back').prepend(icon('chevron', 20));

  addEventListener('popstate', () => render());
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
    e.preventDefault();
    const destino = a.getAttribute('href').slice(1);
    if (a.dataset.replace != null) replace(destino, destino === exibido); // aba: não empilha histórico
    else go(destino);
  });
  return render();
}
