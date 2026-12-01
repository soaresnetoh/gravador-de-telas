// Extração de texto de abas (página web / seleção) via chrome.scripting.
const api = globalThis.browser ?? globalThis.chrome;

const RE_PDF = /\.pdf($|[?#])/i;

/** Função injetada na página. Precisa ser autocontida (é serializada). */
function extrairNaPagina(soSelecao) {
  const titulo = document.title || location.hostname;
  const selecao = String(getSelection?.() ?? '').trim();
  if (soSelecao || selecao.length > 15) {
    if (selecao) return { titulo, texto: selecao, origem: 'seleção' };
    if (soSelecao) return { titulo, texto: '', origem: 'seleção' };
  }
  if (document.contentType === 'application/pdf') return { pdf: true, titulo };

  // Converte HTML em texto com parágrafos, sem executar nada (DOMParser não roda scripts/handlers).
  const htmlParaTexto = (html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const BLOCOS = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,dt,dd,td,th,caption';
    const partes = [];
    for (const el of doc.body.querySelectorAll(BLOCOS)) {
      if (el.parentElement?.closest(BLOCOS)) continue; // já incluído pelo bloco pai
      const t = el.textContent.replace(/\s+/g, ' ').trim();
      if (t) partes.push(t);
    }
    return partes.length ? partes.join('\n\n') : doc.body.textContent;
  };

  try {
    if (typeof Readability === 'function') {
      const artigo = new Readability(document.cloneNode(true), { charThreshold: 300 }).parse();
      if (artigo?.content) {
        const texto = htmlParaTexto(artigo.content);
        if (texto.trim().length > 200) {
          const cabeca = artigo.title && !texto.trimStart().startsWith(artigo.title) ? artigo.title + '\n\n' : '';
          return { titulo: artigo.title || titulo, texto: cabeca + texto, origem: 'artigo' };
        }
      }
    }
  } catch (e) { /* cai no fallback */ }

  return { titulo, texto: document.body?.innerText ?? '', origem: 'página inteira' };
}

/**
 * Lê a aba: devolve { titulo, texto, origem } ou { pdf: true, url }.
 * soSelecao=true: só a seleção (para o menu "Ler seleção", preserva quebras de linha).
 */
export async function extrairAba(tabId, { url, soSelecao = false, frameId } = {}) {
  let tab;
  try { tab = await api.tabs.get(tabId); } catch { /* aba fechada */ }
  const urlAba = url || tab?.url || '';
  if (!soSelecao && RE_PDF.test(urlAba)) return { pdf: true, url: urlAba, titulo: tab?.title };

  const alvo = { tabId, ...(frameId ? { frameIds: [frameId] } : {}) };
  try {
    if (!soSelecao) {
      await api.scripting.executeScript({ target: alvo, files: ['vendor/readability/Readability.js'] });
    }
    const [res] = await api.scripting.executeScript({ target: alvo, func: extrairNaPagina, args: [soSelecao] });
    const r = res?.result;
    if (r?.pdf) return { pdf: true, url: urlAba, titulo: r.titulo };
    if (r) return r;
  } catch (e) {
    // Páginas protegidas (chrome://, loja, visualizador de PDF do Firefox) recusam injeção.
    if (/^https?:|^file:/.test(urlAba) && (await pareceSerPdf(urlAba))) return { pdf: true, url: urlAba, titulo: tab?.title };
    throw new Error(`Não consegui ler esta aba (${e.message || e}). Páginas internas do navegador e da loja de extensões são bloqueadas.`);
  }
  throw new Error('A página não retornou texto.');
}

async function pareceSerPdf(url) {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return (r.headers.get('content-type') || '').includes('pdf');
  } catch { return false; }
}

/** Baixa uma URL qualquer (link do menu) e decide o tipo. */
export async function baixar(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Falha ao baixar (${r.status}): ${url}`);
  const blob = await r.blob();
  const tipo = blob.type || r.headers.get('content-type') || '';
  return { blob, tipo, nome: decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || 'arquivo') };
}
