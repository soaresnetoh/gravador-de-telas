// Extração de texto de PDF com pdf.js; páginas sem texto (escaneadas) vão para OCR.
import { reconhecer } from './ocr.js';
import { juntarLinhas } from './texto.js';
import { url } from './plataforma.js';

let pdfjs;

async function carregarPdfjs() {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdfjs/pdf.min.mjs'); // caminho fixo (relativo a este módulo)
    pdfjs.GlobalWorkerOptions.workerSrc = url('vendor/pdfjs/pdf.worker.min.mjs');
  }
  return pdfjs;
}

/** Monta o texto de uma página respeitando linhas e parágrafos (pelo espaçamento vertical). */
function textoDaPagina(conteudo) {
  const linhas = [];
  let atual = { texto: '', y: null, h: 0 };
  for (const it of conteudo.items) {
    if (!('str' in it)) continue;
    if (atual.y === null && it.str.trim()) { atual.y = it.transform[5]; atual.h = it.height || 0; }
    atual.texto += it.str;
    if (it.hasEOL) { linhas.push(atual); atual = { texto: '', y: null, h: 0 }; }
  }
  if (atual.texto.trim()) linhas.push(atual);

  const validas = linhas.filter((l) => l.texto.trim());
  const gaps = [];
  for (let i = 1; i < validas.length; i++) {
    const g = Math.abs(validas[i - 1].y - validas[i].y);
    if (g > 0) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  const gapNormal = gaps[Math.floor(gaps.length / 2)] || 0;

  let out = '';
  validas.forEach((l, i) => {
    if (i > 0) {
      const g = Math.abs(validas[i - 1].y - l.y);
      out += gapNormal && g > gapNormal * 1.45 ? '\n\n' : '\n';
    }
    out += l.texto.trim();
  });
  return juntarLinhas(out);
}

async function ocrDaPagina(pagina, idioma, aoProgresso) {
  const viewport = pagina.getViewport({ scale: 2.2 });
  const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pagina.render({ canvasContext: ctx, canvas, viewport }).promise;
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return reconhecer(blob, { idioma, aoProgresso });
}

/**
 * Lê o PDF página a página. Chama aoPagina(texto, n, total) conforme avança,
 * para a leitura começar antes do fim da extração.
 */
export async function lerPdf(dados, { idioma = 'por', aoPagina, aoStatus, cancelado = () => false } = {}) {
  const lib = await carregarPdfjs();
  const tarefa = lib.getDocument({
    data: dados instanceof Uint8Array ? dados : new Uint8Array(dados),
    cMapUrl: url('vendor/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: url('vendor/pdfjs/standard_fonts/'),
    wasmUrl: url('vendor/pdfjs/wasm/'),
    iccUrl: url('vendor/pdfjs/iccs/'),
    isEvalSupported: false,
  });
  const doc = await tarefa.promise;

  let titulo = '';
  try { titulo = (await doc.getMetadata())?.info?.Title || ''; } catch { /* sem metadados */ }

  const total = doc.numPages;
  let usouOcr = 0;
  for (let n = 1; n <= total; n++) {
    if (cancelado()) break;
    aoStatus?.(`PDF: página ${n} de ${total}…`);
    const pagina = await doc.getPage(n);
    let texto = textoDaPagina(await pagina.getTextContent());
    if (texto.replace(/\s/g, '').length < 25) {
      usouOcr++;
      aoStatus?.(`PDF: página ${n} de ${total} sem texto — fazendo OCR…`);
      texto = await ocrDaPagina(pagina, idioma, (p) => aoStatus?.(`OCR página ${n}/${total}: ${Math.round(p * 100)}%`));
    }
    pagina.cleanup();
    if (texto.trim()) await aoPagina?.(texto, n, total);
  }
  await tarefa.destroy();
  return { titulo, total, usouOcr };
}
