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
  agendarVerificacao();
  verificarAtualizacao();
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

// ---------- atualizações ----------
// O site publica versao.json (gerado pelo build a partir do package.json e do CHANGELOG.md).
// A extensão consulta ao instalar, ao abrir o navegador e a cada 6 h; havendo versão nova,
// mostra o selo ↑ no ícone e o painel exibe as novidades e como atualizar.
const URL_VERSAO = new URL('versao.json', api.runtime.getManifest().homepage_url).href;
const INTERVALO_MIN = 6 * 60;

/** Compara versões semver: >0 se a > b. */
function compararVersoes(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

async function verificarAtualizacao() {
  const atual = api.runtime.getManifest().version;
  let info;
  try {
    const r = await fetch(`${URL_VERSAO}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const remoto = await r.json();
    info = {
      atual,
      remota: remoto.versao,
      nova: compararVersoes(remoto.versao, atual) > 0,
      novidades: Array.isArray(remoto.novidades) ? remoto.novidades.slice(0, 20) : [],
      publicado: remoto.publicado || '',
      comoAtualizar: remoto.comoAtualizar || api.runtime.getManifest().homepage_url,
      verificadoEm: Date.now(),
    };
  } catch (e) {
    const { atualizacao: anterior } = await api.storage.local.get('atualizacao');
    info = { ...(anterior || {}), atual, erro: e.message || String(e), verificadoEm: Date.now() };
    if (anterior?.remota) info.nova = compararVersoes(anterior.remota, atual) > 0;
  }
  await api.storage.local.set({ atualizacao: info });
  api.action.setBadgeText({ text: info.nova ? '↑' : '' }).catch(() => {});
  if (info.nova) api.action.setBadgeBackgroundColor({ color: '#16a34a' }).catch(() => {});
  api.action.setTitle({ title: info.nova ? `Leitor em Voz — nova versão ${info.remota} disponível` : 'Leitor em Voz' }).catch(() => {});
  return info;
}

function agendarVerificacao() {
  api.alarms.create('verificar-atualizacao', { delayInMinutes: 1, periodInMinutes: INTERVALO_MIN });
}

api.alarms.onAlarm.addListener((alarme) => { if (alarme.name === 'verificar-atualizacao') verificarAtualizacao(); });
api.runtime.onStartup.addListener(() => { agendarVerificacao(); verificarAtualizacao(); });
api.runtime.onMessage.addListener((msg, _remetente, responder) => {
  if (msg?.acao !== 'verificar-atualizacao') return;
  verificarAtualizacao().then(responder);
  return true; // resposta assíncrona
});
