// Painel principal: recebe tarefas, extrai texto (página/PDF/OCR/área de transferência) e lê em voz alta.
import { segmentar, limpar, paraFala } from './lib/texto.js';
import { extrairAba, baixar } from './lib/extrair.js';
import { lerPdf } from './lib/pdf.js';
import { reconhecer } from './lib/ocr.js';
import { VozNavegador, VozEdge } from './lib/vozes.js';
import { EXTENSAO, api, armazenamento } from './lib/plataforma.js';
import { analisar, NOMES } from './lib/idioma.js';
import { traduzir, testarLibre, temTradutorEmbutido } from './lib/traducao.js';
const $ = (id) => document.getElementById(id);

// ---------------- configuração ----------------
const PADRAO = {
  motor: 'navegador',
  vozNavegador: '',
  vozEdge: 'pt-BR-FranciscaNeural',
  servidor: 'http://localhost:5050',
  chave: '',
  velocidade: 1,
  volume: 1,
  tom: 1,
  idioma: 'pt-BR',
  vozesPorIdioma: {}, // `${motor}|${idioma}` -> voz escolhida
  ocr: 'auto',
  traduzir: true,                          // traduz parágrafos de outro idioma para o idioma escolhido
  servidorTraducao: 'http://localhost:5000', // LibreTranslate (alternativa ao tradutor do Chrome)
  chaveTraducao: '',
  auto: true,
  leitorPublico: false, // web: usar r.jina.ai quando o site bloquear (CORS)
};
let cfg = { ...PADRAO };

const motores = { navegador: new VozNavegador(), edge: new VozEdge() };
const motor = () => motores[cfg.motor];

// Idioma do OCR: o escolhido, ou (automático) o do idioma da voz.
const OCR_POR_IDIOMA = { pt: 'por', en: 'eng', es: 'spa', fr: 'fra', de: 'deu', it: 'ita' };
const idiomaOcr = () => (cfg.ocr !== 'auto' ? cfg.ocr : OCR_POR_IDIOMA[cfg.idioma.slice(0, 2)] || 'por+eng');

const AMOSTRAS = {
  pt: 'Olá! Esta é a voz escolhida para a leitura.',
  en: 'Hello! This is the voice chosen for reading.',
  es: '¡Hola! Esta es la voz elegida para la lectura.',
  fr: 'Bonjour ! Voici la voix choisie pour la lecture.',
  de: 'Hallo! Das ist die Stimme, die zum Vorlesen gewählt wurde.',
  it: 'Ciao! Questa è la voce scelta per la lettura.',
  ja: 'こんにちは。これは読み上げ用に選んだ声です。',
  zh: '你好！这是为朗读选择的声音。',
};

/** A voz é do idioma escolhido? ('pt-BR' casa com pt-BR/pt_BR; 'es' casa com qualquer es-*) */
function casaIdioma(idiomaVoz, idioma = cfg.idioma) {
  if (idioma === '*') return true;
  const v = String(idiomaVoz || '').replace('_', '-').toLowerCase();
  const alvo = idioma.toLowerCase();
  return v === alvo || v.startsWith(alvo + '-') || (alvo.length === 2 && v.slice(0, 2) === alvo);
}

function aplicarCfgNosMotores() {
  motores.navegador.configurar({ voz: cfg.vozNavegador, velocidade: cfg.velocidade, volume: cfg.volume, tom: cfg.tom });
  motores.edge.configurar({ voz: cfg.vozEdge, servidor: cfg.servidor, chave: cfg.chave, velocidade: cfg.velocidade, volume: cfg.volume });
}
const salvarCfg = () => armazenamento.set('cfg', cfg);

// ---------------- estado da leitura ----------------
const estado = {
  titulo: '',
  segs: [],          // [{ texto, paragrafo }]
  idx: 0,
  tocando: false,
  pausado: false,
  modoPausa: null,   // 'audio' (pausa real) | 'reiniciar' (recomeça a frase)
  carregando: false, // ainda chegando texto (PDF/OCR)
  geracao: 0,        // invalida laços de leitura antigos
  proxParagrafo: 0,
  docId: 0,
  brutos: [],        // textos originais (antes da tradução), para retraduzir ao trocar o idioma
  semAuto: false,
};
let filaTexto = Promise.resolve(); // mantém a ordem dos trechos (a tradução é assíncrona)
let avisarMaisTexto = null;

// ---------------- status / UI ----------------
function status(msg, erro = false) {
  const el = $('status');
  el.textContent = msg;
  el.classList.toggle('erro', erro);
}

function atualizarControles() {
  const b = $('b-tocar');
  const tocandoDeVerdade = estado.tocando && !estado.pausado;
  b.textContent = tocandoDeVerdade ? '⏸' : '▶';
  b.setAttribute('aria-label', tocandoDeVerdade ? 'Pausar' : 'Tocar');
  const total = estado.segs.length;
  $('posicao').textContent = total ? `${Math.min(estado.idx + 1, total)} / ${total}${estado.carregando ? '…' : ''}` : '';
  document.title = estado.titulo ? `${tocandoDeVerdade ? '▶ ' : ''}${estado.titulo}` : 'Leitor em Voz';
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = tocandoDeVerdade ? 'playing' : estado.tocando ? 'paused' : 'none';
}

function renderizarNovos(desde) {
  const main = $('texto');
  main.querySelector('.vazio')?.remove();
  for (let i = desde; i < estado.segs.length; i++) {
    const s = estado.segs[i];
    let p = main.lastElementChild;
    if (!p || Number(p.dataset.p) !== s.paragrafo) {
      p = document.createElement('p');
      p.dataset.p = s.paragrafo;
      main.appendChild(p);
    }
    const span = document.createElement('span');
    span.className = 'f';
    span.dataset.i = i;
    span.textContent = s.texto;
    p.append(span, ' ');
  }
}

function destacar(i, rolar = true) {
  const main = $('texto');
  main.querySelector('span.f.atual')?.classList.remove('atual');
  const span = main.querySelector(`span.f[data-i="${i}"]`);
  if (!span) return;
  span.classList.add('atual');
  // marca como lidas as anteriores (só as próximas da atual, para não varrer o livro todo)
  for (let k = Math.max(0, i - 30); k < i; k++) main.querySelector(`span.f[data-i="${k}"]`)?.classList.add('lida');
  if (rolar) {
    const r = span.getBoundingClientRect(), m = main.getBoundingClientRect();
    if (r.top < m.top + 40 || r.bottom > m.bottom - 40) span.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

// ---------------- documento ----------------
function novoDocumento(titulo) {
  parar();
  estado.titulo = titulo || 'Texto';
  estado.segs = [];
  estado.idx = 0;
  estado.proxParagrafo = 0;
  estado.carregando = true;
  estado.brutos = [];
  estado.traduzido = '';
  estado.erroTraducao = false;
  estado.docId++;
  filaTexto = Promise.resolve();
  motores.edge.limparCache();
  $('titulo').textContent = estado.titulo;
  $('texto').replaceChildren();
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: estado.titulo, artist: 'Leitor em Voz' });
  atualizarControles();
  return estado.docId;
}

/** Traduz os parágrafos que estão em outro idioma (a decisão é por parágrafo e pela maioria). */
async function traduzirSePreciso(texto, docId) {
  if (!cfg.traduzir || cfg.idioma === '*') return texto;
  const alvo = cfg.idioma.slice(0, 2).toLowerCase();
  const pars = limpar(texto).split(/\n+/);
  const { porParagrafo } = analisar(pars);
  // agrupa por idioma de origem só os parágrafos que NÃO estão no idioma escolhido
  const grupos = {};
  porParagrafo.forEach((id, i) => { if (id && id !== alvo) (grupos[id] ??= []).push(i); });
  if (!Object.keys(grupos).length) return texto; // já está (quase todo) no idioma escolhido
  for (const [de, indices] of Object.entries(grupos)) {
    if (docId !== estado.docId) return texto;
    status(`Traduzindo do ${NOMES[de] || de} para o ${NOMES[alvo] || alvo}…`);
    try {
      const r = await traduzir(indices.map((i) => pars[i]), de, alvo, { servidor: cfg.servidorTraducao, chave: cfg.chaveTraducao });
      indices.forEach((i, k) => { pars[i] = r.textos[k]; });
      estado.traduzido = `traduzido do ${NOMES[de] || de} (${r.motor})`;
    } catch (e) {
      status(`Não consegui traduzir do ${NOMES[de] || de}: ${e.message}. Lendo no idioma original. Veja ⚙️ → Tradução.`, true);
      estado.erroTraducao = true;
    }
  }
  return pars.join('\n\n');
}

function adicionarTexto(texto, docId = estado.docId) {
  if (docId !== estado.docId) return filaTexto;
  estado.brutos.push(texto);
  filaTexto = filaTexto
    .then(() => traduzirSePreciso(texto, docId))
    .then((t) => inserirTexto(t, docId))
    .catch((e) => status(e.message || String(e), true));
  return filaTexto;
}

function inserirTexto(texto, docId) {
  if (docId !== estado.docId) return; // documento já foi trocado
  const novos = segmentar(texto, estado.proxParagrafo);
  if (!novos.length) return;
  estado.proxParagrafo = novos[novos.length - 1].paragrafo + 1;
  const desde = estado.segs.length;
  estado.segs.push(...novos);
  renderizarNovos(desde);
  avisarMaisTexto?.();
  if (cfg.auto && !estado.semAuto && !estado.tocando && desde === 0) tocar(0);
  atualizarControles();
}

function finalizarDocumento(docId = estado.docId) {
  filaTexto = filaTexto.then(() => {
    if (docId !== estado.docId) return;
    estado.carregando = false;
    avisarMaisTexto?.();
    if (!estado.segs.length) status('Não encontrei texto para ler.', true);
    else if (!estado.tocando && !estado.erroTraducao) status((estado.traduzido ? `Pronto (${estado.traduzido}).` : 'Pronto.') + (cfg.auto ? '' : ' Aperte ▶ para ouvir.'));
    if (estado.traduzido) $('titulo').title = estado.traduzido;
    atualizarControles();
    salvarProgresso(true);
  });
  return filaTexto;
}

function lerTexto(texto, titulo) {
  const t = limpar(texto);
  if (!t) return status('Nada para ler.', true);
  const id = novoDocumento(titulo);
  adicionarTexto(t, id);
  return finalizarDocumento(id);
}

/** Refaz o documento a partir do original (ao trocar idioma/tradução), mantendo a posição aproximada. */
async function reprocessar() {
  if (!estado.brutos.length) return;
  const tocava = estado.tocando && !estado.pausado;
  const proporcao = estado.segs.length ? estado.idx / estado.segs.length : 0;
  const brutos = estado.brutos.slice(), titulo = estado.titulo;
  const id = novoDocumento(titulo);
  estado.semAuto = true;
  brutos.forEach((b) => adicionarTexto(b, id));
  await finalizarDocumento(id);
  estado.semAuto = false;
  if (id !== estado.docId || !estado.segs.length) return;
  estado.idx = Math.min(estado.segs.length - 1, Math.round(proporcao * estado.segs.length));
  destacar(estado.idx);
  atualizarControles();
  if (tocava) tocar(estado.idx);
}

// ---------------- leitura ----------------
async function tocar(desde = estado.idx) {
  if (!estado.segs.length) return;
  motores.navegador.parar();
  motores.edge.parar();
  const gen = ++estado.geracao;
  estado.tocando = true;
  estado.pausado = false;
  estado.modoPausa = null;
  atualizarControles();

  let i = Math.max(0, Math.min(desde, estado.segs.length - 1));
  while (gen === estado.geracao) {
    if (i >= estado.segs.length) {
      if (!estado.carregando) break;
      status('Aguardando mais texto…');
      await new Promise((ok) => { avisarMaisTexto = ok; });
      continue;
    }
    estado.idx = i;
    destacar(i);
    atualizarControles();
    salvarProgresso();
    const m = motor();
    for (let k = 1; k <= 3; k++) { const s = estado.segs[i + k]; if (s) m.preparar(paraFala(s.texto), i + k); }
    status(cfg.motor === 'edge' ? `Lendo com ${cfg.vozEdge}` : 'Lendo…');
    try {
      await m.falar(paraFala(estado.segs[i].texto), i);
    } catch (e) {
      if (e.cancelado || gen !== estado.geracao) return;
      status(e.message || String(e), true);
      estado.tocando = false;
      atualizarControles();
      return;
    }
    if (gen !== estado.geracao) return;
    i++;
  }
  if (gen === estado.geracao) {
    estado.tocando = false;
    estado.idx = 0;
    $('texto').querySelector('span.f.atual')?.classList.remove('atual');
    status('Fim da leitura.');
    atualizarControles();
    salvarProgresso(true);
  }
}

function pausar() {
  if (!estado.tocando || estado.pausado) return;
  estado.pausado = true;
  if (cfg.motor === 'edge' && !motores.edge.audio.paused) {
    estado.modoPausa = 'audio';
    motores.edge.pausar();
  } else {
    // Pausa da Web Speech API é instável: paramos e recomeçamos a frase ao continuar.
    estado.modoPausa = 'reiniciar';
    estado.geracao++;
    motor().parar();
  }
  status('Pausado.');
  atualizarControles();
}

function continuar() {
  if (!estado.pausado) return;
  if (estado.modoPausa === 'audio') {
    estado.pausado = false;
    motores.edge.continuar();
    status(`Lendo com ${cfg.vozEdge}`);
    atualizarControles();
  } else {
    tocar(estado.idx);
  }
}

function alternar() {
  if (!estado.tocando) return tocar(estado.idx);
  estado.pausado ? continuar() : pausar();
}

function parar() {
  estado.geracao++;
  estado.tocando = false;
  estado.pausado = false;
  motores.navegador.parar();
  motores.edge.parar();
  avisarMaisTexto?.();
  atualizarControles();
}

function irPara(i) {
  if (!estado.segs.length) return;
  i = Math.max(0, Math.min(i, estado.segs.length - 1));
  estado.idx = i;
  destacar(i);
  if (estado.tocando && !estado.pausado) tocar(i);
  else { if (estado.pausado) { parar(); } atualizarControles(); }
}

// ---------------- progresso (continuar de onde parou) ----------------
let ultimoSalvo = 0;
function salvarProgresso(forcar = false) {
  const agora = Date.now();
  if (!forcar && agora - ultimoSalvo < 3000) return;
  ultimoSalvo = agora;
  const tamanho = estado.segs.reduce((n, s) => n + s.texto.length, 0);
  if (!estado.segs.length || tamanho > (EXTENSAO ? 2_000_000 : 1_000_000)) return;
  armazenamento.set('ultimo', { titulo: estado.titulo, segs: estado.segs, idx: estado.idx });
}

async function restaurarProgresso() {
  const ultimo = await armazenamento.get('ultimo');
  if (!ultimo?.segs?.length) return;
  estado.titulo = ultimo.titulo;
  estado.segs = ultimo.segs;
  estado.idx = ultimo.idx || 0;
  estado.proxParagrafo = (ultimo.segs.at(-1)?.paragrafo ?? 0) + 1;
  $('titulo').textContent = estado.titulo;
  $('texto').replaceChildren();
  renderizarNovos(0);
  destacar(estado.idx);
  status('Leitura anterior restaurada — aperte ▶ para continuar.');
  atualizarControles();
}

// ---------------- fontes de texto ----------------
async function executar(rotulo, fn) {
  try {
    status(rotulo);
    await fn();
  } catch (e) {
    console.error(e);
    // fecha só um documento que estava carregando; a mensagem de erro vem DEPOIS, para não ser trocada por "Pronto"
    if (estado.carregando) await finalizarDocumento();
    status(e.message || String(e), true);
  }
}

async function lerPdfDados(dados, titulo) {
  const id = novoDocumento(titulo || 'PDF');
  const r = await lerPdf(dados, {
    idioma: idiomaOcr(),
    aoStatus: (m) => { if (id === estado.docId && !estado.tocando) status(m); else if (id === estado.docId) $('posicao').title = m; },
    aoPagina: (texto) => adicionarTexto(texto, id),
    cancelado: () => id !== estado.docId,
  });
  if (r.titulo && id === estado.docId) { estado.titulo = r.titulo; $('titulo').textContent = r.titulo; }
  await finalizarDocumento(id);
  const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  if (r.usouOcr && id === estado.docId) status(`${pl(r.total, 'página', 'páginas')} (${pl(r.usouOcr, 'lida', 'lidas')} por OCR).`);
}

async function lerImagem(imagem, titulo = 'Imagem') {
  const id = novoDocumento(titulo);
  status('Reconhecendo texto da imagem (OCR)…');
  const texto = await reconhecer(imagem, {
    idioma: idiomaOcr(),
    aoProgresso: (p) => status(`OCR: ${Math.round(p * 100)}%`),
  });
  adicionarTexto(texto, id);
  await finalizarDocumento(id);
}

async function carregarReadability() {
  if (typeof globalThis.Readability === 'function') return;
  await new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = 'vendor/readability/Readability.js';
    s.onload = ok; s.onerror = erro;
    document.head.appendChild(s);
  });
}

async function lerHtml(html, titulo) {
  await carregarReadability();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const artigo = new globalThis.Readability(doc).parse();
  const corpo = new DOMParser().parseFromString(artigo?.content || html, 'text/html').body;
  const blocos = [...corpo.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,td')]
    .filter((el) => !el.parentElement?.closest('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,td'))
    .map((el) => el.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
  lerTexto(blocos.length ? blocos.join('\n\n') : corpo.textContent, artigo?.title || titulo);
}

/** Decide o que fazer com um arquivo/blob pelo tipo e nome. */
async function lerArquivo(blob, nome = 'arquivo') {
  const tipo = blob.type || '';
  if (tipo.includes('pdf') || /\.pdf$/i.test(nome)) return lerPdfDados(await blob.arrayBuffer(), nome);
  if (tipo.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(nome)) return lerImagem(blob, nome);
  if (tipo.includes('html') || /\.html?$/i.test(nome)) return lerHtml(await blob.text(), nome);
  if (tipo.startsWith('text/') || /\.(txt|md|csv|srt|vtt)$/i.test(nome) || !tipo) return lerTexto(await blob.text(), nome);
  throw new Error(`Tipo de arquivo não suportado: ${tipo || nome}`);
}

async function lerAba(tabId, url, soSelecao = false, frameId) {
  if (!EXTENSAO) throw new Error('Ler outras abas só funciona com a extensão instalada. Aqui, copie o texto e use 📋 Copiado.');
  if (tabId === undefined) {
    const [t] = await api.tabs.query({ active: true, lastFocusedWindow: true });
    if (!t) throw new Error('Nenhuma aba ativa.');
    tabId = t.id; url = t.url;
  }
  const r = await extrairAba(tabId, { url, soSelecao, frameId });
  if (r.pdf) {
    status('Baixando o PDF…');
    const { blob } = await baixar(r.url).catch((e) => {
      if (/^file:/.test(r.url)) throw new Error('Para PDFs locais: ative "Permitir acesso a URLs de arquivo" nos detalhes da extensão, ou use 📂 Arquivo.');
      throw e;
    });
    return lerPdfDados(await blob.arrayBuffer(), r.titulo || nomeDaUrl(r.url));
  }
  if (!r.texto?.trim()) throw new Error(soSelecao ? 'Nenhum texto selecionado.' : 'A página não tem texto legível.');
  lerTexto(r.texto, r.origem === 'seleção' ? `Seleção — ${r.titulo}` : r.titulo);
}

const nomeDaUrl = (u) => decodeURIComponent(String(u).split(/[?#]/)[0].split('/').pop() || u);

async function lerUrl(url) {
  if (/^blob:/.test(url)) throw new Error('Esta imagem/arquivo é interno da página. Copie a imagem e use 📋 Copiado.');
  status('Baixando…');
  const { blob, nome } = await baixar(url);
  return lerArquivo(blob, nome);
}

// ---------------- ler um link ----------------
/** Markdown (resposta do r.jina.ai) -> texto corrido. */
function markdownParaTexto(md) {
  return md
    .replace(/^Title:.*$|^URL Source:.*$|^Published Time:.*$|^Markdown Content:\s*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')            // imagens
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')         // links -> texto
    .replace(/^#{1,6}\s+/gm, '')                       // títulos
    .replace(/^\s*[-*+]\s+/gm, '')                     // marcadores
    .replace(/^\s*>\s?/gm, '')                         // citações
    .replace(/(\*\*|__|\*|_|`{1,3})(.+?)\1/g, '$2')   // ênfase / código
    .replace(/^[=\-*_]{3,}\s*$/gm, '')                 // linhas horizontais
    .replace(/\n{3,}/g, '\n\n');
}

async function lerLink(endereco) {
  let url;
  try { url = new URL(endereco.trim()); } catch { throw new Error('Endereço inválido. Use algo como https://site.com/pagina'); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Só endereços http:// ou https://');
  if (EXTENSAO) return lerUrl(url.href); // a extensão lê qualquer site direto

  // Web: tenta direto (funciona se o site liberar CORS); senão, o leitor público, se permitido.
  try {
    status('Baixando a página…');
    const r = await fetch(url.href);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    return lerArquivo(blob, decodeURIComponent(url.pathname.split('/').pop() || url.hostname));
  } catch (e) {
    if (!cfg.leitorPublico) {
      throw new Error(`O site ${url.hostname} não deixa outras páginas lerem o conteúdo. Marque "usar o serviço público r.jina.ai" em 🔗 Link, ou instale a extensão (lê qualquer site).`);
    }
  }
  status(`Buscando ${url.hostname} pelo r.jina.ai…`);
  const r = await fetch(`https://r.jina.ai/${url.href}`, { headers: { Accept: 'text/plain' } });
  if (!r.ok) throw new Error(`r.jina.ai respondeu HTTP ${r.status}${r.status === 429 ? ' (limite de uso; tente em 1 minuto)' : ''}`);
  const md = await r.text();
  const titulo = (md.match(/^Title:\s*(.+)$/m) || [])[1] || url.hostname;
  return lerTexto(markdownParaTexto(md), titulo.trim());
}

async function lerClipboard() {
  try {
    if (navigator.clipboard?.read) {
      const itens = await navigator.clipboard.read();
      for (const it of itens) {
        const img = it.types.find((t) => t.startsWith('image/'));
        if (img) return lerImagem(await it.getType(img), 'Imagem copiada');
      }
      for (const it of itens) {
        if (it.types.includes('text/plain')) return lerTexto(await (await it.getType('text/plain')).text(), 'Texto copiado');
        if (it.types.includes('text/html')) return lerHtml(await (await it.getType('text/html')).text(), 'Texto copiado');
      }
    } else {
      const t = await navigator.clipboard.readText();
      if (t) return lerTexto(t, 'Texto copiado');
    }
    status('A área de transferência está vazia (ou tem um formato que não sei ler).', true);
  } catch (e) {
    console.warn('clipboard', e);
    $('texto').focus();
    status('O navegador não liberou a área de transferência. Clique neste painel e aperte Ctrl+V.', true);
  }
}

// ---------------- tarefas vindas do background ----------------
let ultimaTarefa = 0;
async function processarTarefa(t) {
  if (!t || t.ts <= ultimaTarefa || Date.now() - t.ts > 60_000) return;
  ultimaTarefa = t.ts;
  api.storage.session.remove('tarefa').catch(() => {});
  switch (t.tipo) {
    case 'selecao':
      return executar('Lendo a seleção…', async () => {
        try { await lerAba(t.tabId, undefined, true, t.frameId); }
        catch { lerTexto(t.texto, 'Seleção'); } // fallback: texto do menu (sem quebras de linha)
      });
    case 'pagina': return executar('Extraindo o texto da página…', () => lerAba(t.tabId, t.url));
    case 'imagem': return executar('Baixando a imagem…', () => lerUrl(t.url));
    case 'url': return executar('Baixando…', () => lerUrl(t.url));
    case 'clipboard': return executar('Lendo a área de transferência…', lerClipboard);
  }
}

// ---------------- vozes (UI) ----------------
function escolherVozPadrao(lista) {
  // preferência: vozes neurais/naturais > Google > a primeira do idioma
  return (lista.find((v) => /Natural|Neural|Online/i.test(v.nome + v.id) && !/Multilingual/i.test(v.id))
    || lista.find((v) => /Natural|Neural|Online/i.test(v.nome + v.id))
    || lista.find((v) => /Google/i.test(v.nome)) || lista[0])?.id || '';
}

async function preencherVozes() {
  const sel = $('voz');
  const ehEdge = cfg.motor === 'edge';
  sel.replaceChildren(new Option('Carregando…', ''));
  const todas = await motor().listarVozes();
  let lista = todas.filter((v) => casaIdioma(v.idioma));
  const semVozNoIdioma = !lista.length;
  if (semVozNoIdioma) lista = todas;
  lista.sort((a, b) => a.idioma.localeCompare(b.idioma) || a.nome.localeCompare(b.nome));
  const mostrarIdioma = cfg.idioma === '*' || cfg.idioma.length === 2 || semVozNoIdioma;
  sel.replaceChildren(...lista.map((v) => new Option(mostrarIdioma ? `${v.nome} — ${v.idioma}` : v.nome, v.id)));

  const chave = ehEdge ? 'vozEdge' : 'vozNavegador';
  const memoria = cfg.vozesPorIdioma[`${cfg.motor}|${cfg.idioma}`];
  if (memoria && lista.some((v) => v.id === memoria)) cfg[chave] = memoria;
  else if (!lista.some((v) => v.id === cfg[chave])) cfg[chave] = escolherVozPadrao(lista);
  salvarCfg();
  sel.value = cfg[chave];
  aplicarCfgNosMotores();

  if (semVozNoIdioma) {
    status(`Nenhuma voz ${cfg.motor === 'edge' ? 'do Edge' : 'do navegador'} para este idioma — mostrando todas.`, true);
  }
  if (!ehEdge) {
    const temNatural = todas.some((v) => /Natural/i.test(v.nome));
    $('dica-navegador').textContent = temNatural
      ? 'Este navegador tem vozes neurais "Natural" da Microsoft (Edge). ☁ = voz online.'
      : todas.length ? '☁ = voz online. Para vozes neurais, use o Microsoft Edge ou o motor "Edge neural".'
        : 'Nenhuma voz encontrada. No Linux, instale speech-dispatcher + espeak-ng, ou use o motor "Edge neural".';
  }
}

// ---------------- velocidade ----------------
const PRESETS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
let reinicioVelocidade = null;

function mostrarVelocidade() {
  const v = cfg.velocidade;
  $('velocidade').value = v;
  const sel = $('velocidade-rapida');
  sel.querySelector('option[data-custom]')?.remove();
  if (!PRESETS.includes(v)) {
    // valor do ajuste fino que não está na lista: mostra como opção extra
    const o = new Option(`${v}×`, String(v));
    o.dataset.custom = '1';
    sel.add(o, [...sel.options].find((x) => Number(x.value) > v) || null);
  }
  sel.value = String(v);
}

function proximaVelocidade(direcao) {
  const v = cfg.velocidade;
  return direcao > 0 ? PRESETS.find((p) => p > v + 1e-9) ?? 3 : [...PRESETS].reverse().find((p) => p < v - 1e-9) ?? 0.5;
}

function definirVelocidade(valor) {
  const v = Math.round(Math.min(3, Math.max(0.5, Number(valor) || 1)) * 100) / 100;
  if (v === cfg.velocidade) return mostrarVelocidade();
  cfg.velocidade = v;
  mostrarVelocidade();
  motores.navegador.ajustar({ velocidade: v });
  motores.edge.ajustar({ velocidade: v }); // Edge: muda na hora (playbackRate)
  salvarCfg();
  // Vozes do navegador não mudam a velocidade no meio da frase: recomeça a frase atual já na nova velocidade.
  if (cfg.motor === 'navegador' && estado.tocando && !estado.pausado) {
    clearTimeout(reinicioVelocidade);
    reinicioVelocidade = setTimeout(() => { if (estado.tocando && !estado.pausado) tocar(estado.idx); }, 350);
  }
  status(`Velocidade ${v}×`);
}

// ---------------- versão / atualização ----------------
async function versaoInstalada() {
  if (EXTENSAO) return api.runtime.getManifest().version;
  try { return (await (await fetch('manifest.json', { cache: 'no-store' })).json()).version; } catch { return ''; }
}

/** Mostra o aviso de nova versão. O conteúdo vem do site (versao.json): sempre como texto, nunca HTML. */
function mostrarAtualizacao(info) {
  const caixa = $('aviso-atualizacao');
  if (!EXTENSAO || !info?.nova) { caixa.hidden = true; return; }
  $('atu-titulo').textContent = `🆕 Nova versão ${info.remota} disponível (você tem a ${info.atual}).`;
  const lista = $('atu-lista');
  lista.replaceChildren(...(info.novidades || []).map((n) => Object.assign(document.createElement('li'), { textContent: String(n) })));
  $('atu-detalhes').hidden = !lista.children.length;
  const link = String(info.comoAtualizar || '');
  $('atu-link').href = /^https:\/\//.test(link) ? link : api.runtime.getManifest().homepage_url;
  caixa.hidden = false;
}

async function iniciarVersao() {
  const v = await versaoInstalada();
  $('versao-atual').textContent = EXTENSAO ? `Leitor em Voz ${v}` : `Versão web ${v} (sempre a mais recente)`;
  $('b-verificar').hidden = !EXTENSAO;
  if (!EXTENSAO) return;
  mostrarAtualizacao(await armazenamento.get('atualizacao'));
  api.storage.onChanged.addListener((mud, area) => {
    if (area === 'local' && mud.atualizacao) mostrarAtualizacao(mud.atualizacao.newValue);
  });
  $('b-verificar').onclick = async () => {
    status('Verificando atualização no site…');
    try {
      const info = await api.runtime.sendMessage({ acao: 'verificar-atualizacao' });
      if (info?.erro) status(`Não consegui verificar: ${info.erro}`, true);
      else if (info?.nova) status(`Nova versão ${info.remota} disponível — veja o aviso acima.`);
      else status(`Você está na versão mais recente (${info?.atual}).`);
    } catch (e) { status(`Não consegui verificar: ${e.message}`, true); }
  };
}

function mostrarTraducao() {
  const b = $('b-traduzir');
  b.setAttribute('aria-pressed', String(cfg.traduzir));
  b.title = cfg.traduzir
    ? 'Tradução LIGADA: o que estiver em outro idioma é traduzido para o idioma escolhido (palavras soltas não). Clique para desligar.'
    : 'Tradução DESLIGADA: lê no idioma original. Clique para ligar.';
  $('dica-traducao').textContent = temTradutorEmbutido()
    ? 'Usa o tradutor embutido do Chrome (no seu computador). Na 1ª vez de cada idioma, o modelo é baixado. Se falhar, usa o LibreTranslate abaixo.'
    : 'Este navegador não tem tradutor embutido: a tradução usa o servidor LibreTranslate (docker compose do projeto).';
}

function aplicarMotorNaUi() {
  document.body.classList.toggle('motor-edge', cfg.motor === 'edge');
  document.body.classList.toggle('motor-navegador', cfg.motor !== 'edge');
}

// ---------------- permissões ----------------
async function checarPermissao() {
  if (!EXTENSAO) return;
  try {
    const ok = await api.permissions.contains({ origins: ['<all_urls>'] });
    $('aviso-permissao').hidden = ok;
  } catch { /* navegador sem a API */ }
}

// ---------------- eventos ----------------
function ligarEventos() {
  $('b-tocar').onclick = alternar;
  $('b-parar').onclick = () => { parar(); status('Parado.'); };
  $('b-voltar').onclick = () => irPara(estado.idx - 1);
  $('b-avancar').onclick = () => irPara(estado.idx + 1);

  $('velocidade').oninput = (e) => definirVelocidade(e.target.value);
  $('velocidade-rapida').onchange = (e) => definirVelocidade(e.target.value);
  $('volume').oninput = (e) => {
    cfg.volume = Number(e.target.value);
    motores.navegador.ajustar({ volume: cfg.volume });
    motores.edge.ajustar({ volume: cfg.volume });
    salvarCfg();
  };
  $('tom').oninput = (e) => { cfg.tom = Number(e.target.value); motores.navegador.ajustar({ tom: cfg.tom }); salvarCfg(); };

  $('motor').onchange = async (e) => {
    const tocava = estado.tocando && !estado.pausado;
    parar();
    cfg.motor = e.target.value;
    salvarCfg();
    aplicarMotorNaUi();
    await preencherVozes();
    if (tocava) tocar(estado.idx);
  };
  $('voz').onchange = (e) => {
    cfg[cfg.motor === 'edge' ? 'vozEdge' : 'vozNavegador'] = e.target.value;
    cfg.vozesPorIdioma[`${cfg.motor}|${cfg.idioma}`] = e.target.value;
    salvarCfg();
    aplicarCfgNosMotores();
    if (estado.tocando && !estado.pausado) tocar(estado.idx);
  };
  $('idioma').onchange = async (e) => {
    const tocava = estado.tocando && !estado.pausado;
    cfg.idioma = e.target.value;
    salvarCfg();
    await preencherVozes();
    if (cfg.traduzir && estado.brutos.length) return reprocessar(); // retraduz e continua do mesmo ponto
    if (tocava) tocar(estado.idx); // continua da mesma frase com a voz do novo idioma
  };
  $('ocr').onchange = (e) => { cfg.ocr = e.target.value; salvarCfg(); };
  $('b-traduzir').onclick = () => {
    cfg.traduzir = !cfg.traduzir;
    salvarCfg();
    mostrarTraducao();
    status(cfg.traduzir ? 'Tradução ligada: textos em outro idioma serão traduzidos.' : 'Tradução desligada: lê no idioma original.');
    if (estado.brutos.length) reprocessar();
  };
  $('servidor-traducao').onchange = (e) => { cfg.servidorTraducao = e.target.value.trim(); salvarCfg(); };
  $('chave-traducao').onchange = (e) => { cfg.chaveTraducao = e.target.value.trim(); salvarCfg(); };
  $('b-testar-traducao').onclick = async () => {
    status('Testando o LibreTranslate…');
    try { status(`LibreTranslate OK ✔ ("Hello world" → "${await testarLibre({ servidor: cfg.servidorTraducao, chave: cfg.chaveTraducao })}")`); }
    catch (e) { status(`Falhou: ${e.message}`, true); }
  };
  $('auto').onchange = (e) => { cfg.auto = e.target.checked; salvarCfg(); };
  $('servidor').onchange = (e) => {
    cfg.servidor = e.target.value.trim() || PADRAO.servidor;
    salvarCfg(); aplicarCfgNosMotores(); preencherVozes();
  };
  $('chave').onchange = (e) => { cfg.chave = e.target.value.trim(); salvarCfg(); aplicarCfgNosMotores(); };
  $('b-testar').onclick = async () => {
    status('Testando o servidor de vozes do Edge…');
    try { await motores.edge.testar(); status('Servidor OK ✔'); preencherVozes(); }
    catch (e) { status(`Falhou: ${e.message}`, true); }
  };
  $('b-ouvir').onclick = async () => {
    parar();
    const idiomaVoz = (await motor().listarVozes()).find((v) => v.id === $('voz').value)?.idioma || cfg.idioma;
    const amostra = AMOSTRAS[idiomaVoz.slice(0, 2).toLowerCase()] || AMOSTRAS.en;
    motores.edge.cache.delete(-1); // a amostra muda conforme o idioma
    try { await motor().falar(amostra, -1); }
    catch (e) { if (!e.cancelado) status(e.message, true); }
  };

  $('f-pagina').onclick = () => executar('Extraindo o texto da página…', () => lerAba());
  $('f-clipboard').onclick = () => executar('Lendo a área de transferência…', lerClipboard);
  $('f-arquivo').onclick = () => $('arquivo').click();
  $('arquivo').onchange = (e) => {
    const f = e.target.files?.[0];
    if (f) executar(`Abrindo ${f.name}…`, () => lerArquivo(f, f.name));
    e.target.value = '';
  };
  $('f-texto').onclick = () => { $('entrada').value = ''; $('dlg-texto').showModal(); };
  $('f-link').onclick = () => { $('leitor-publico').checked = cfg.leitorPublico; $('dlg-link').showModal(); $('link').select(); };
  $('dlg-link').onclose = () => {
    if ($('dlg-link').returnValue !== 'ler') return;
    if (cfg.leitorPublico !== $('leitor-publico').checked) { cfg.leitorPublico = $('leitor-publico').checked; salvarCfg(); }
    const endereco = $('link').value;
    if (endereco.trim()) executar('Abrindo o link…', () => lerLink(endereco));
  };
  $('dlg-texto').onclose = () => {
    if ($('dlg-texto').returnValue === 'ler') lerTexto($('entrada').value, 'Texto digitado');
  };
  $('b-permissao').onclick = async () => {
    try { await api.permissions.request({ origins: ['<all_urls>'] }); } catch { /* recusado */ }
    checarPermissao();
  };

  $('texto').addEventListener('click', (e) => {
    const span = e.target.closest('span.f');
    if (!span) return;
    const i = Number(span.dataset.i);
    if (estado.tocando && !estado.pausado) tocar(i);
    else { estado.idx = i; destacar(i, false); tocar(i); }
  });

  // Colar (Ctrl+V) em qualquer lugar do painel
  document.addEventListener('paste', (e) => {
    if (e.target.closest?.('textarea, input')) return;
    const dt = e.clipboardData;
    const arq = [...(dt?.files || [])][0];
    e.preventDefault();
    if (arq) return executar('Lendo o que foi colado…', () => lerArquivo(arq, arq.name || 'Imagem colada'));
    const texto = dt?.getData('text/plain');
    if (texto) return lerTexto(texto, 'Texto colado');
    const html = dt?.getData('text/html');
    if (html) return executar('Lendo o que foi colado…', () => lerHtml(html, 'Texto colado'));
  });

  // Arrastar e soltar
  let profundidade = 0;
  document.addEventListener('dragenter', (e) => { e.preventDefault(); profundidade++; $('soltar').hidden = false; });
  document.addEventListener('dragleave', () => { if (--profundidade <= 0) { profundidade = 0; $('soltar').hidden = true; } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    profundidade = 0;
    $('soltar').hidden = true;
    const arq = e.dataTransfer?.files?.[0];
    if (arq) return executar(`Abrindo ${arq.name}…`, () => lerArquivo(arq, arq.name));
    const url = e.dataTransfer?.getData('text/uri-list')?.split('\n').find((l) => l && !l.startsWith('#'));
    if (url) return executar('Baixando…', () => lerUrl(url.trim()));
    const texto = e.dataTransfer?.getData('text/plain');
    if (texto) lerTexto(texto, 'Texto arrastado');
  });

  // Teclado
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, select, dialog') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === ' ' && !e.target.closest?.('button')) { e.preventDefault(); alternar(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); irPara(estado.idx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); irPara(estado.idx - 1); }
    else if (e.key === 'Escape') { parar(); status('Parado.'); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); definirVelocidade(proximaVelocidade(+1)); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); definirVelocidade(proximaVelocidade(-1)); }
  });

  // Teclas de mídia / controles do sistema
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => (estado.pausado ? continuar() : tocar(estado.idx)));
    ms.setActionHandler('pause', pausar);
    ms.setActionHandler('stop', parar);
    ms.setActionHandler('nexttrack', () => irPara(estado.idx + 1));
    ms.setActionHandler('previoustrack', () => irPara(estado.idx - 1));
  }

  // Mensagens e tarefas do background (só na extensão)
  if (!EXTENSAO) return;
  api.runtime.onMessage.addListener((msg) => { if (msg?.acao === 'alternar') alternar(); });
  api.storage.onChanged.addListener((mud, area) => {
    if (area === 'session' && mud.tarefa?.newValue) processarTarefa(mud.tarefa.newValue);
  });
}

// ---------------- início ----------------
async function iniciar() {
  const salvo = await armazenamento.get('cfg');
  document.body.classList.add(EXTENSAO ? 'extensao' : 'web');
  $('aviso-web').hidden = EXTENSAO;
  cfg = { ...PADRAO, ...(salvo || {}) };
  $('motor').value = cfg.motor;
  mostrarVelocidade();
  $('volume').value = cfg.volume;
  $('tom').value = cfg.tom;
  $('idioma').value = cfg.idioma;
  $('servidor-traducao').value = cfg.servidorTraducao;
  $('chave-traducao').value = cfg.chaveTraducao;
  mostrarTraducao();
  cfg.vozesPorIdioma ??= {};
  $('ocr').value = cfg.ocr;
  $('auto').checked = cfg.auto;
  $('servidor').value = cfg.servidor;
  $('chave').value = cfg.chave;
  aplicarMotorNaUi();
  aplicarCfgNosMotores();
  ligarEventos();
  checarPermissao();
  preencherVozes();
  iniciarVersao();

  const tarefa = EXTENSAO ? (await api.storage.session.get('tarefa')).tarefa : null;
  if (tarefa && Date.now() - tarefa.ts < 60_000) processarTarefa(tarefa);
  else restaurarProgresso();
}

iniciar();
