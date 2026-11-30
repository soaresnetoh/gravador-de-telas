// Organização da tela: painel de opções em abas (recolhível e com largura ajustável),
// altura da prévia ajustável e modo maximizado. Tudo fica salvo neste navegador.

const KEY = 'gravador:view';
const PANEL_MIN = 300;
const PANEL_DEFAULT = 400;
const PREVIEW_MIN = 180;
const TABS = ['area', 'camera', 'audio', 'config', 'gravacoes'];

const $ = (sel) => document.querySelector(sel);

export function initView() {
  const layout = $('#layout');
  const panel = $('#panel');
  const splitter = $('#splitter');
  const preview = $('.preview');
  const handle = $('#pvHandle');
  const maxBtn = $('#maxBtn');
  const panelBtn = $('#panelBtn');
  const recDot = $('#recDot');
  const tabs = [...panel.querySelectorAll('[data-tab]')];
  const panes = [...panel.querySelectorAll('[data-pane]')];

  const view = { tab: 'area', collapsed: false, panelW: PANEL_DEFAULT, maxi: false, previewH: null };
  try { Object.assign(view, JSON.parse(localStorage.getItem(KEY)) ?? {}); } catch { /* usa o padrão */ }
  if (!TABS.includes(view.tab)) view.tab = 'area';
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* modo privado */ } };

  const maxPanel = () => Math.max(PANEL_MIN, Math.min(900, layout.clientWidth * 0.6));
  const clampPanel = (w) => Math.round(Math.min(maxPanel(), Math.max(PANEL_MIN, w)));

  function apply() {
    layout.classList.toggle('collapsed', view.collapsed);
    layout.style.setProperty('--panel-w', `${clampPanel(view.panelW)}px`);
    document.body.classList.toggle('maxi', view.maxi);
    maxBtn.setAttribute('aria-pressed', String(view.maxi));
    maxBtn.title = view.maxi ? 'Sair do modo maximizado (volta ao layout normal)' : 'Maximizar a prévia na janela';
    panelBtn.setAttribute('aria-pressed', String(!view.collapsed));
    for (const t of tabs) {
      const on = t.dataset.tab === view.tab;
      t.setAttribute('aria-selected', String(on && !view.collapsed));
      t.tabIndex = on ? 0 : -1;
    }
    for (const p of panes) p.hidden = p.dataset.pane !== view.tab;
    if (view.tab === 'gravacoes' && !view.collapsed) recDot.hidden = true;
    preview.classList.toggle('custom-h', !!view.previewH);
    preview.style.height = view.previewH ? `${view.previewH}px` : '';
  }

  function showTab(tab) {
    // Clicar na aba que já está aberta recolhe o painel (como nos editores de código).
    if (tab === view.tab && !view.collapsed) view.collapsed = true;
    else { view.tab = tab; view.collapsed = false; }
    apply();
    save();
  }

  tabs.forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  // Setas trocam de aba (padrão de acessibilidade para abas).
  panel.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!next) return;
    e.preventDefault();
    const t = tabs[(i + next + tabs.length) % tabs.length];
    view.tab = t.dataset.tab;
    view.collapsed = false;
    apply();
    save();
    t.focus();
  });
  $('#panelCollapse').addEventListener('click', () => { view.collapsed = !view.collapsed; apply(); save(); });
  panelBtn.addEventListener('click', () => { view.collapsed = !view.collapsed; apply(); save(); });
  maxBtn.addEventListener('click', () => { view.maxi = !view.maxi; apply(); save(); });

  // Arraste genérico com captura do ponteiro.
  function drag(el, onMove, onEnd) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* segue sem captura */ }
      el.classList.add('dragging');
      document.body.classList.add('dragging-ui');
      const move = (ev) => onMove(ev);
      const up = () => {
        el.classList.remove('dragging');
        document.body.classList.remove('dragging-ui');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        onEnd();
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  }

  // Largura do painel: arraste a divisória (ou setas com ela em foco).
  drag(splitter, (e) => {
    const right = panel.getBoundingClientRect().right;
    view.panelW = clampPanel(right - e.clientX - splitter.offsetWidth / 2);
    apply();
  }, save);
  splitter.addEventListener('dblclick', () => { view.panelW = PANEL_DEFAULT; apply(); save(); });
  splitter.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
    if (!d) return;
    e.preventDefault();
    view.panelW = clampPanel(view.panelW + d);
    apply();
    save();
  });

  // Altura da prévia: arraste a alça embaixo dela. Duplo clique volta ao automático (16:9).
  const maxPreview = () => Math.max(PREVIEW_MIN, innerHeight - 140);
  drag(handle, (e) => {
    const top = preview.getBoundingClientRect().top;
    view.previewH = Math.round(Math.min(maxPreview(), Math.max(PREVIEW_MIN, e.clientY - top)));
    apply();
  }, save);
  handle.addEventListener('dblclick', () => { view.previewH = null; apply(); save(); });
  handle.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -24, ArrowDown: 24 }[e.key];
    if (!d) return;
    e.preventDefault();
    const cur = view.previewH ?? preview.getBoundingClientRect().height;
    view.previewH = Math.round(Math.min(maxPreview(), Math.max(PREVIEW_MIN, cur + d)));
    apply();
    save();
  });

  addEventListener('resize', apply);
  apply();

  return {
    // Gravação nova: marca a aba Gravações se ela não estiver à vista.
    notifyRecording() {
      if (view.tab !== 'gravacoes' || view.collapsed) recDot.hidden = false;
    },
    showTab(tab) { view.tab = tab; view.collapsed = false; apply(); save(); },
    get maximized() { return view.maxi; },
    toggleMax() { view.maxi = !view.maxi; apply(); save(); },
  };
}
