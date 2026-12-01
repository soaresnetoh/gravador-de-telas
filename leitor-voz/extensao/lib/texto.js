// Limpeza e segmentação de texto em frases (unidade de leitura e de destaque).

const MAX_FRASE = 600; // frases maiores são quebradas (vírgula / espaço)

/** Normaliza espaços e quebras; mantém parágrafos separados por linha em branco. */
export function limpar(texto) {
  return String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[  -​  　]/g, ' ')
    .replace(/­/g, '') // hífen opcional
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Junta linhas "quebradas" de OCR/PDF: une a palavra hifenizada no fim da linha
 * e transforma quebra simples em espaço, preservando parágrafos (linha em branco).
 */
export function juntarLinhas(texto) {
  return limpar(texto)
    .replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' '))
    .join('\n\n');
}

const segmentador = typeof Intl !== 'undefined' && Intl.Segmenter
  ? new Intl.Segmenter('pt', { granularity: 'sentence' })
  : null;

function quebrarLonga(frase) {
  if (frase.length <= MAX_FRASE) return [frase];
  const partes = [];
  let resto = frase;
  while (resto.length > MAX_FRASE) {
    let corte = Math.max(resto.lastIndexOf(', ', MAX_FRASE), resto.lastIndexOf('; ', MAX_FRASE));
    if (corte < MAX_FRASE * 0.4) corte = resto.lastIndexOf(' ', MAX_FRASE);
    if (corte < MAX_FRASE * 0.4) corte = MAX_FRASE;
    partes.push(resto.slice(0, corte + 1).trim());
    resto = resto.slice(corte + 1).trim();
  }
  if (resto) partes.push(resto);
  return partes;
}

/** Divide um parágrafo em frases. */
export function frases(paragrafo) {
  const p = paragrafo.trim();
  if (!p) return [];
  let lista;
  if (segmentador) {
    lista = Array.from(segmentador.segment(p), (s) => s.segment.trim());
  } else {
    lista = p.match(/[^.!?…]+(?:[.!?…]+["')\]»]*|$)/g) || [p];
  }
  return juntarAbreviacoes(lista.filter((f) => /[\p{L}\p{N}]/u.test(f))).flatMap(quebrarLonga);
}

// "Dr.", "Sra.", "Prof.", "p. ex.", iniciais "J." etc. não terminam frase.
const RE_ABREV = /(?:^|\s)(?:dr|dra|sr|sra|srta|prof|profa|eng|av|art|cap|fig|pág|pag|p|pp|ex|vol|nº|n|obs|etc|séc|tel|jr|mr|mrs|ms|st|vs|inc|ltda|cia|\p{Lu})\.$/iu;
function juntarAbreviacoes(lista) {
  const out = [];
  for (const f of lista) {
    if (out.length && RE_ABREV.test(out[out.length - 1]) && /^[\p{Ll}\p{Lu}\d]/u.test(f) && !/\betc\.$/i.test(out[out.length - 1])) {
      out[out.length - 1] += ' ' + f;
    } else {
      out.push(f);
    }
  }
  return out;
}

/** Texto -> [{ texto, paragrafo }] */
export function segmentar(texto, paragrafoInicial = 0) {
  const out = [];
  limpar(texto).split(/\n+/).forEach((par, i) => {
    for (const f of frases(par)) out.push({ texto: f, paragrafo: paragrafoInicial + i });
  });
  return out;
}

/** Ajustes só para a fala (não alteram o texto exibido). */
export function paraFala(frase) {
  return frase
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/[_*#~`|<>]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
