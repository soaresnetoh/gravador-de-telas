// Tradução de parágrafos. Ordem de tentativa:
//   1) Tradutor embutido do Chrome (API Translator, Chrome 138+): roda no computador, sem servidor.
//   2) Servidor LibreTranslate (open source, docker compose deste projeto) — serve para Firefox/Edge.

const tradutores = new Map(); // "en>pt" -> Promise<Translator>

// Códigos aceitos por cada motor (a maioria usa o código de 2 letras).
const codigo = (idioma) => String(idioma || '').slice(0, 2).toLowerCase();

async function tradutorChrome(de, para) {
  const T = globalThis.Translator;
  if (!T?.create) return null;
  const chave = `${de}>${para}`;
  if (!tradutores.has(chave)) {
    tradutores.set(chave, (async () => {
      const disp = await T.availability({ sourceLanguage: de, targetLanguage: para });
      if (disp === 'unavailable') return null;
      // 'downloadable' exige um clique do usuário (ativação) para baixar o modelo na 1ª vez.
      return T.create({ sourceLanguage: de, targetLanguage: para });
    })().catch((e) => { tradutores.delete(chave); throw e; }));
  }
  return tradutores.get(chave);
}

/** O tradutor embutido do Chrome existe neste navegador? */
export const temTradutorEmbutido = () => typeof globalThis.Translator?.create === 'function';

async function libre(textos, de, para, { servidor, chave }) {
  const r = await fetch(servidor.replace(/\/+$/, '') + '/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(120000),
    body: JSON.stringify({ q: textos, source: de || 'auto', target: para, format: 'text', ...(chave ? { api_key: chave } : {}) }),
  });
  if (!r.ok) throw new Error(`LibreTranslate respondeu HTTP ${r.status}`);
  const j = await r.json();
  const out = Array.isArray(j.translatedText) ? j.translatedText : [j.translatedText];
  if (out.length !== textos.length) throw new Error('LibreTranslate devolveu um número diferente de textos');
  return out;
}

/** Testa o servidor LibreTranslate. */
export async function testarLibre({ servidor, chave }) {
  const [t] = await libre(['Hello world'], 'en', 'pt', { servidor, chave });
  return t;
}

/**
 * Traduz uma lista de textos de `de` para `para`.
 * Retorna { textos, motor } — motor: 'chrome' | 'libre'. Lança erro se nenhum motor funcionar.
 */
export async function traduzir(textos, de, para, { servidor, chave } = {}) {
  const origem = codigo(de), destino = codigo(para);
  const erros = [];
  try {
    const t = await tradutorChrome(origem, destino);
    if (t) {
      const out = [];
      for (const txt of textos) out.push(await t.translate(txt));
      return { textos: out, motor: 'tradutor do Chrome' };
    }
  } catch (e) {
    erros.push(`Chrome: ${e.message || e}`);
  }
  if (servidor) {
    try {
      return { textos: await libre(textos, origem, destino, { servidor, chave }), motor: 'LibreTranslate' };
    } catch (e) {
      erros.push(`LibreTranslate: ${e.message || e}`);
    }
  }
  throw new Error(erros.length ? erros.join(' · ') : 'nenhum tradutor disponível');
}
