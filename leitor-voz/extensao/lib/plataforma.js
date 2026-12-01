// O mesmo código roda como extensão (Chrome/Edge/Firefox) ou como página web (GitHub Pages).
// Este módulo esconde as diferenças: armazenamento, URLs dos arquivos e APIs só de extensão.

const ext = globalThis.browser ?? globalThis.chrome;

/** true quando roda como extensão instalada; false na página web. */
export const EXTENSAO = !!ext?.runtime?.id;

/** API da extensão (undefined na página web). */
export const api = EXTENSAO ? ext : undefined;

// Raiz dos arquivos do leitor (a pasta que tem player.html), independente de onde estiver publicado.
const RAIZ = new URL('../', import.meta.url);

/** URL absoluta de um arquivo do leitor, ex.: url('vendor/pdfjs/pdf.min.mjs'). */
export const url = (caminho) => (EXTENSAO ? api.runtime.getURL(caminho) : new URL(caminho, RAIZ).href);

const PREFIXO = 'leitor-voz:';

/** Armazenamento persistente: storage.local na extensão, localStorage na web. */
export const armazenamento = {
  async get(chave) {
    if (EXTENSAO) return (await api.storage.local.get(chave))[chave];
    try { return JSON.parse(localStorage.getItem(PREFIXO + chave) ?? 'null') ?? undefined; } catch { return undefined; }
  },
  async set(chave, valor) {
    if (EXTENSAO) return api.storage.local.set({ [chave]: valor });
    try { localStorage.setItem(PREFIXO + chave, JSON.stringify(valor)); } catch { /* cota cheia: ignora */ }
  },
};
