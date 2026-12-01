// Background: menus de contexto, atalhos e abertura do painel lateral.
// O trabalho pesado (extração, OCR, voz) acontece no painel (player.html).
const api = globalThis.browser ?? globalThis.chrome;
const FIREFOX = typeof globalThis.browser !== 'undefined' && !!api.runtime.getBrowserInfo;

// ---------- painel ----------
// IMPORTANTE: precisa ser chamado de forma síncrona dentro do evento do usuário
// (clique no menu/atalho), antes de qualquer await — senão o navegador recusa.
function abrirPainel(tab) {
  try {
    if (FIREFOX) return api.sidebarAction.open().catch(() => {});
    const windowId = tab?.windowId;
    if (windowId !== undefined) return api.sidePanel.open({ windowId }).catch(() => {});
  } catch (e) {
    console.warn('Não foi possível abrir o painel', e);
  }
}

// Entrega uma tarefa ao painel. O painel lê ao abrir ou escuta a mudança se já estiver aberto.
function enviarTarefa(tarefa) {
  return api.storage.session.set({ tarefa: { ...tarefa, ts: Date.now() } });
}

// ---------- instalação ----------
api.runtime.onInstalled.addListener(() => {
  api.contextMenus.removeAll(() => {
    const m = (id, title, contexts, extra = {}) => api.contextMenus.create({ id, title, contexts, ...extra });
    m('ler-selecao', 'Ler em voz alta: "%s"', ['selection']);
    m('ler-pagina', 'Ler esta página em voz alta', ['page', 'frame']);
    m('ler-imagem', 'Ler o texto desta imagem (OCR)', ['image']);
    m('ler-link', 'Ler este PDF/link em voz alta', ['link']);
    m('ler-clipboard', 'Ler o que copiei', ['page', 'action', 'editable']);
  });
  if (!FIREFOX) api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

if (!FIREFOX) {
  api.runtime.onStartup.addListener(() => api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {}));
} else {
  api.action.onClicked.addListener(() => api.sidebarAction.toggle());
}

// ---------- menus ----------
api.contextMenus.onClicked.addListener((info, tab) => {
  abrirPainel(tab); // primeiro, ainda dentro do gesto do usuário
  switch (info.menuItemId) {
    case 'ler-selecao':
      // selectionText achata quebras de linha; o painel tenta pegar a seleção completa da aba.
      enviarTarefa({ tipo: 'selecao', texto: info.selectionText, tabId: tab?.id, frameId: info.frameId });
      break;
    case 'ler-pagina':
      enviarTarefa({ tipo: 'pagina', tabId: tab?.id, url: info.frameUrl || info.pageUrl || tab?.url });
      break;
    case 'ler-imagem':
      enviarTarefa({ tipo: 'imagem', url: info.srcUrl, tabId: tab?.id });
      break;
    case 'ler-link':
      enviarTarefa({ tipo: 'url', url: info.linkUrl });
      break;
    case 'ler-clipboard':
      enviarTarefa({ tipo: 'clipboard' });
      break;
  }
});

// ---------- atalhos ----------
api.commands.onCommand.addListener((comando, tab) => {
  if (comando === 'pausar') {
    api.runtime.sendMessage({ acao: 'alternar' }).catch(() => {}); // sem painel aberto: nada a pausar
    return;
  }
  abrirPainel(tab);
  const enviar = (t) => enviarTarefa({ ...t });
  if (comando === 'clipboard') return enviar({ tipo: 'clipboard' });
  if (comando === 'ler') {
    if (tab?.id !== undefined) return enviar({ tipo: 'pagina', tabId: tab.id, url: tab.url });
    api.tabs.query({ active: true, currentWindow: true }).then(([t]) => t && enviar({ tipo: 'pagina', tabId: t.id, url: t.url }));
  }
});
