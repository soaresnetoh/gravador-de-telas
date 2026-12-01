// Detecção de idioma local, sem rede: escrita (alfabeto) + palavras muito frequentes.
// Serve para decidir o idioma PREDOMINANTE de um parágrafo/documento — palavras soltas
// de outro idioma não mudam o resultado.

const PALAVRAS = {
  pt: 'o a e em que não de para com uma os as um se na no do da dos das por mais como mas foi ao ele ela é são está também já quando muito nos isso você seu sua ou ser tem pelo pela até ainda entre depois sem mesmo aos eles elas essa esse este esta então porque onde há fazer sobre só então',
  es: 'que de el la los las y en un una por con no se del al lo es su para como más pero sus le ya fue este ha sí porque esta son entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante uno ni contra ese eso ante ellos esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho',
  en: 'the of and to in is it you that he was for on are with as his they be at one have this from or had by not but what some we can out other were all there when up use your how said an each she which do their time if will way about many then them would write like so these her long make thing see him two has look more day could go come did my no most who over know than call first people may down side been now find',
  fr: 'le de un être et à il avoir ne je son que se qui ce dans en du elle au pour pas que vous par sur faire plus dire me on mon lui nous comme mais pouvoir avec tout y aller voir en bien où sans tu ou leur homme si deux mari moi vouloir te femme venir quand grand celui notre devoir là jour prendre même votre tout rien petit encore aussi quelque dont tout mer trouver donner temps ça peu même falloir sous parler alors est les des une sont',
  de: 'der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einem über einen so zum war haben nur oder aber vor zur bis mehr durch man sein wurde sei ich du wir ihr kann können schon wenn',
  it: 'di e il la che è per un in non a una sono con si da del le al gli lo ma come più ha anche della nel se o mi questo ci dei ne tutto alla essere io ho molto bene quando mio cosa fatto perché solo suo quello noi sua tu loro dove questa gli sempre ancora delle ti già allora hanno lei stato',
};

const MAPAS = Object.fromEntries(Object.entries(PALAVRAS).map(([k, v]) => [k, new Set(v.split(/\s+/))]));

// Letras/sinais característicos de cada idioma latino.
const SINAIS = {
  pt: /[ãõç]|ção\b|ções\b|\b(não|você|muito|ainda|foi|isso|então|mas|ao|pelo|pela|nos|num|numa)\b/giu,
  es: /[ñ¿¡]|ción\b|\b(qué|él|muy|pero|los|las|del|el|y|hay|fue)\b/giu,
  fr: /[èëœîïûù]|\bc'est\b|\bqu'|\bd'|\bl'/giu, // ê/â/à ficam de fora: são comuns em português
  de: /[äöüß]|\bsch|ung\b|\bnicht\b/giu,
  it: /\b(gli|della|degli|perché|così)\b|zione\b/giu,
  en: /\b(the|and|of|is|are|was|were|this|that|with)\b/giu,
};

/** Detecta o idioma de um texto. Retorna { idioma: 'pt'|'en'|'es'|'fr'|'de'|'it'|'ja'|'zh'|'ko'|'ru'|'ar'|..., confianca: 0..1 } */
export function detectar(texto) {
  // ignora endereços, caminhos, arquivos e código (about:x#/y, a/b.json, foo_bar, `x`): não são "idioma"
  const t = String(texto || '')
    .replace(/\b[a-z][\w+.-]*:\/?\/?[^\s]+/gi, ' ')
    .replace(/[^\s]*[/\\#=_@][^\s]*/g, ' ')
    .replace(/\b[\w-]+\.(json|js|mjs|html?|css|md|pdf|png|jpe?g|xpi|zip|sh|ya?ml|txt)\b/gi, ' ');
  const letras = t.match(/\p{L}/gu)?.length || 0;
  if (letras < 3) return { idioma: null, confianca: 0 };

  // 1) Escritas não latinas: decide pela proporção de caracteres.
  const conta = (re) => t.match(re)?.length || 0;
  const kana = conta(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = conta(/\p{Script=Han}/gu);
  const hangul = conta(/\p{Script=Hangul}/gu);
  const cir = conta(/\p{Script=Cyrillic}/gu);
  const arab = conta(/\p{Script=Arabic}/gu);
  const grego = conta(/\p{Script=Greek}/gu);
  const hebr = conta(/\p{Script=Hebrew}/gu);
  const devan = conta(/\p{Script=Devanagari}/gu);
  const escritas = [['ja', kana + (kana ? han : 0)], ['zh', kana ? 0 : han], ['ko', hangul], ['ru', cir], ['ar', arab], ['el', grego], ['he', hebr], ['hi', devan]];
  const [melhorEscrita, qtd] = escritas.sort((a, b) => b[1] - a[1])[0];
  if (qtd / letras > 0.4) return { idioma: melhorEscrita, confianca: Math.min(1, qtd / letras) };

  // 2) Latinas: palavras frequentes + sinais característicos.
  const palavras = t.toLowerCase().match(/[\p{L}']+/gu) || [];
  const pontos = {};
  for (const id of Object.keys(MAPAS)) {
    let p = 0;
    for (const w of palavras) if (MAPAS[id].has(w)) p++;
    p += (t.match(SINAIS[id]) || []).length * 1.5;
    pontos[id] = p;
  }
  const ordem = Object.entries(pontos).sort((a, b) => b[1] - a[1]);
  const [primeiro, p1] = ordem[0];
  const p2 = ordem[1][1];
  if (p1 < 2) return { idioma: null, confianca: 0 };
  return { idioma: primeiro, confianca: Math.max(0, Math.min(1, (p1 - p2) / p1 + Math.min(palavras.length, 40) / 200)) };
}

/**
 * Detecta o idioma de cada parágrafo e o predominante do conjunto (ponderado pelo tamanho).
 * Parágrafos curtos/ambíguos herdam o predominante.
 */
export function analisar(paragrafos) {
  const peso = {};
  const brutos = paragrafos.map((p) => {
    const d = detectar(p);
    if (d.idioma) peso[d.idioma] = (peso[d.idioma] || 0) + p.length * (0.5 + d.confianca);
    return d;
  });
  const predominante = Object.entries(peso).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  // Para CONTRARIAR o predominante, o parágrafo precisa ser substancial (8+ palavras) e claro (confiança ≥ 0,45):
  // assim palavras e frases curtas em outro idioma não disparam tradução.
  const porParagrafo = brutos.map((d, i) => {
    if (!d.idioma || d.idioma === predominante) return predominante;
    const palavras = (paragrafos[i].match(/\p{L}+/gu) || []).length;
    return palavras >= 8 && d.confianca >= 0.45 ? d.idioma : predominante;
  });
  return { predominante, porParagrafo };
}

export const NOMES = {
  pt: 'português', en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano',
  ja: 'japonês', zh: 'chinês', ko: 'coreano', ru: 'russo', ar: 'árabe', el: 'grego', he: 'hebraico', hi: 'hindi',
};
