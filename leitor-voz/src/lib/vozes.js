// Motores de voz. Interface comum:
//   listarVozes() -> [{ id, nome, idioma }]
//   falar(texto, idx) -> Promise (resolve ao terminar; rejeita com {cancelado:true} se parado)
//   preparar(texto, idx)  (pré-carrega; opcional)
//   pausar() / continuar() / parar() / ajustar({ velocidade, volume })

const cancelado = () => Object.assign(new Error('cancelado'), { cancelado: true });

// =====================================================================
// 1) Vozes do navegador (Web Speech API)
//    - Microsoft Edge: inclui as vozes neurais "Microsoft ... Online (Natural)"
//    - Chrome: "Google português do Brasil" + vozes do sistema
//    - Firefox: vozes do sistema (no Linux, speech-dispatcher)
// =====================================================================
export class VozNavegador {
  constructor() {
    this.cfg = { voz: '', velocidade: 1, volume: 1, tom: 1 };
    this.atual = null;
  }

  listarVozes() {
    return new Promise((ok) => {
      const pegar = () => speechSynthesis.getVoices().map((v) => ({
        id: v.voiceURI, nome: v.name + (v.localService ? '' : ' ☁'), idioma: v.lang,
      }));
      const lista = pegar();
      if (lista.length) return ok(lista);
      const t = setTimeout(() => ok(pegar()), 1500);
      speechSynthesis.addEventListener('voiceschanged', () => { clearTimeout(t); ok(pegar()); }, { once: true });
    });
  }

  configurar(cfg) { Object.assign(this.cfg, cfg); }

  falar(texto) {
    this.parar(true);
    return new Promise((ok, erro) => {
      const u = new SpeechSynthesisUtterance(texto);
      const voz = speechSynthesis.getVoices().find((v) => v.voiceURI === this.cfg.voz);
      if (voz) { u.voice = voz; u.lang = voz.lang; } else { u.lang = 'pt-BR'; }
      u.rate = this.cfg.velocidade;
      u.volume = this.cfg.volume;
      u.pitch = this.cfg.tom;
      u.onend = () => { if (this.atual === u) { this.atual = null; ok(); } };
      u.onerror = (e) => {
        if (this.atual !== u) return;
        this.atual = null;
        if (e.error === 'interrupted' || e.error === 'canceled') erro(cancelado());
        else erro(new Error(`Erro da voz do navegador: ${e.error}`));
      };
      u._rejeitar = erro;
      this.atual = u;
      speechSynthesis.speak(u);
    });
  }

  preparar() {}
  pausar() { speechSynthesis.pause(); }
  continuar() { speechSynthesis.resume(); }
  parar() {
    const u = this.atual;
    this.atual = null; // faz o onerror('interrupted') ser ignorado
    speechSynthesis.cancel();
    u?._rejeitar?.(cancelado());
  }
  limparCache() {}
  // Velocidade/volume valem a partir da próxima frase (limitação da Web Speech API).
  ajustar(cfg) { this.configurar(cfg); }
}

// =====================================================================
// 2) Vozes neurais do Edge via servidor openai-edge-tts
//    (API compatível com OpenAI: POST /v1/audio/speech). Pode rodar local
//    (docker compose deste projeto) ou no seu servidor.
// =====================================================================
export const VOZES_EDGE_PADRAO = [
  ['pt-BR-FranciscaNeural', 'Francisca (pt-BR, feminina)'],
  ['pt-BR-AntonioNeural', 'Antonio (pt-BR, masculina)'],
  ['pt-BR-ThalitaMultilingualNeural', 'Thalita multilíngue (pt-BR, feminina)'],
  ['pt-PT-RaquelNeural', 'Raquel (pt-PT, feminina)'],
  ['pt-PT-DuarteNeural', 'Duarte (pt-PT, masculina)'],
  ['en-US-AvaMultilingualNeural', 'Ava multilíngue (en-US)'],
  ['en-US-AndrewMultilingualNeural', 'Andrew multilíngue (en-US)'],
  ['es-ES-ElviraNeural', 'Elvira (es-ES)'],
].map(([id, nome]) => ({ id, nome, idioma: id.slice(0, 5) }));

export class VozEdge {
  static listaBoa = new Map(); // servidor -> última lista completa de vozes

  constructor() {
    this.cfg = { voz: 'pt-BR-FranciscaNeural', servidor: 'http://localhost:5050', chave: '', velocidade: 1, volume: 1 };
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.cache = new Map(); // idx -> Promise<objectURL>
    this.chaveCache = '';
    this.fimAtual = null;
  }

  configurar(cfg) {
    Object.assign(this.cfg, cfg);
    const chave = `${this.cfg.servidor}|${this.cfg.voz}`;
    if (chave !== this.chaveCache) { this.limparCache(); this.chaveCache = chave; }
  }

  base() { return this.cfg.servidor.replace(/\/+$/, ''); }
  cabecalhos() {
    const h = { 'Content-Type': 'application/json' };
    if (this.cfg.chave) h.Authorization = `Bearer ${this.cfg.chave}`;
    return h;
  }

  async listarVozes() {
    // /v1/voices sem parâmetro só traz o idioma padrão do servidor; ?language=all e /all trazem todas.
    // O servidor às vezes responde 500 (falha ao buscar a lista na Microsoft): tenta de novo e,
    // se tudo falhar, usa a última lista boa deste servidor (ou a lista embutida).
    const chave = this.base();
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      for (const caminho of ['/v1/voices?language=all', '/v1/voices/all']) {
        try {
          const r = await fetch(this.base() + caminho, { headers: this.cabecalhos(), signal: AbortSignal.timeout(8000) });
          if (!r.ok) continue;
          const j = await r.json();
          const arr = Array.isArray(j) ? j : j.voices || j.data || [];
          const lista = arr.map((v) => {
            if (typeof v === 'string') return { id: v, nome: v, idioma: v.slice(0, 5) };
            const id = v.name || v.ShortName || v.id || v.voice;
            return { id, nome: v.FriendlyName || v.display_name || id, idioma: v.language || v.Locale || v.locale || String(id).slice(0, 5) };
          }).filter((v) => v.id && /Neural/.test(v.id));
          if (lista.length > VOZES_EDGE_PADRAO.length) { VozEdge.listaBoa.set(chave, lista); return lista; }
        } catch { /* tenta a próxima rota */ }
      }
    }
    return VozEdge.listaBoa.get(chave) || VOZES_EDGE_PADRAO;
  }

  async testar() {
    const r = await fetch(this.base() + '/v1/audio/speech', {
      method: 'POST', headers: this.cabecalhos(), signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ model: 'tts-1', input: 'Teste.', voice: this.cfg.voz, response_format: 'mp3', speed: 1 }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text().catch(() => '')}`.trim());
    return true;
  }

  sintetizar(texto, idx) {
    if (this.cache.has(idx)) return this.cache.get(idx);
    const p = (async () => {
      let ultimoErro;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          const r = await fetch(this.base() + '/v1/audio/speech', {
            method: 'POST', headers: this.cabecalhos(), signal: AbortSignal.timeout(30000),
            body: JSON.stringify({ model: 'tts-1', input: texto, voice: this.cfg.voz, response_format: 'mp3', speed: 1 }),
          });
          if (!r.ok) throw new Error(`servidor de voz respondeu HTTP ${r.status}`);
          return URL.createObjectURL(await r.blob());
        } catch (e) {
          ultimoErro = e;
          await new Promise((ok) => setTimeout(ok, 600 * (tentativa + 1)));
        }
      }
      throw new Error(`Vozes do Edge indisponíveis em ${this.base()}: ${ultimoErro?.message}. Verifique o servidor nas configurações.`);
    })();
    p.catch(() => this.cache.delete(idx));
    this.cache.set(idx, p);
    return p;
  }

  preparar(texto, idx) { this.sintetizar(texto, idx).catch(() => {}); }

  async falar(texto, idx) {
    this.parar(true);
    const meu = Symbol('fala');
    this.token = meu;
    const src = await this.sintetizar(texto, idx);
    if (this.token !== meu) throw cancelado();
    return new Promise((ok, erro) => {
      const a = this.audio;
      // defaultPlaybackRate: ao carregar um áudio novo o navegador volta playbackRate para ele.
      a.defaultPlaybackRate = this.cfg.velocidade;
      a.src = src;
      a.playbackRate = this.cfg.velocidade;
      a.preservesPitch = true;
      a.volume = this.cfg.volume;
      a.onended = () => { this.fimAtual = null; this.liberar(idx); ok(); };
      a.onerror = () => { this.fimAtual = null; erro(new Error('Falha ao tocar o áudio')); };
      this.fimAtual = erro;
      a.play().catch((e) => { if (this.token === meu) erro(e); });
    });
  }

  liberar(idx) {
    // libera áudios já tocados (mantém o atual e próximos)
    for (const [k, p] of this.cache) {
      if (k < idx - 1) { p.then((u) => URL.revokeObjectURL(u)).catch(() => {}); this.cache.delete(k); }
    }
  }

  limparCache() {
    for (const p of this.cache.values()) p.then((u) => URL.revokeObjectURL(u)).catch(() => {});
    this.cache.clear();
  }

  pausar() { this.audio.pause(); }
  continuar() { this.audio.play().catch(() => {}); }
  parar() {
    this.token = null;
    this.audio.pause();
    const fim = this.fimAtual;
    this.fimAtual = null;
    fim?.(cancelado());
  }
  // Aqui velocidade e volume mudam na hora, no meio da frase.
  ajustar(cfg) {
    Object.assign(this.cfg, cfg);
    this.audio.defaultPlaybackRate = this.cfg.velocidade;
    this.audio.playbackRate = this.cfg.velocidade;
    this.audio.volume = this.cfg.volume;
  }
}
