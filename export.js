// Baixar um vídeo: o original ou uma versão menor/em outro formato, para compartilhar.
// A conversão roda no próprio navegador (WebCodecs), mais rápido que o tempo real, com o
// Mediabunny (libs/mediabunny, MPL-2.0). A biblioteca só é carregada quando a janela abre.

const LIB = './libs/mediabunny/mediabunny.min.mjs';

// eff = bits necessários em relação ao H.264 para a mesma nitidez.
const OUT_FORMATS = [
  { id: 'mp4-avc', label: 'MP4 · H.264 (mais compatível)', container: 'mp4', video: 'avc', eff: 1 },
  { id: 'mp4-hevc', label: 'MP4 · HEVC/H.265 (menor, players recentes)', container: 'mp4', video: 'hevc', eff: 0.7 },
  { id: 'mp4-av1', label: 'MP4 · AV1 (bem menor)', container: 'mp4', video: 'av1', eff: 0.6 },
  { id: 'webm-vp9', label: 'WebM · VP9 (menor)', container: 'webm', video: 'vp9', eff: 0.7 },
  { id: 'webm-av1', label: 'WebM · AV1 (bem menor)', container: 'webm', video: 'av1', eff: 0.6 },
  { id: 'webm-vp8', label: 'WebM · VP8', container: 'webm', video: 'vp8', eff: 1.1 },
  { id: 'm4a', label: 'Só áudio · M4A', container: 'mp4', audioOnly: true },
  { id: 'weba', label: 'Só áudio · WebM (Opus)', container: 'webm', audioOnly: true },
];

// Lado menor máximo em px (resolução), bits por pixel por quadro, fps (0 = manter) e bitrate do áudio.
const PRESETS = {
  small: { res: 720, bpp: 0.06, fps: 30, audio: 96000, suffix: '720p' },
  tiny: { res: 480, bpp: 0.05, fps: 24, audio: 64000, suffix: '480p' },
  medium: { res: 1080, bpp: 0.1, fps: 30, audio: 128000, suffix: '1080p' },
};
const MIN_VIDEO_BPS = 150e3;
const ASSUMED_FPS = 30; // quando a taxa original é mantida (vídeo de tela costuma ter até 30)

const $ = (sel) => document.querySelector(sel);
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const fmtSize = (b) => (b >= 1e9 ? `${(b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`
  : b >= 1e6 ? `${(b / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: b < 1e7 ? 1 : 0 })} MB`
    : `${Math.max(1, Math.round(b / 1e3))} KB`);
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function initExport({ log = () => {} } = {}) {
  const dlg = $('#exportDialog');
  const ui = {
    name: $('#exportName'), info: $('#exportInfo'), custom: $('#exportCustom'),
    format: $('#exFormat'), res: $('#exRes'), quality: $('#exQuality'), fps: $('#exFps'),
    note: $('#exportNote'), progress: $('#exportProgress'), bar: $('#exportBar'), status: $('#exportStatus'),
    go: $('#exportGo'), cancel: $('#exportCancel'),
    presets: [...dlg.querySelectorAll('input[name="exportPreset"]')],
    est: Object.fromEntries([...dlg.querySelectorAll('[data-est]')].map((e) => [e.dataset.est, e])),
  };

  let mb = null; // biblioteca carregada
  let src = null; // { file, name, size, duration, width, height, hasVideo, hasAudio, videoBps }
  let encodable = new Set();
  let aacOk = false;
  let job = null; // conversão em andamento
  let openId = 0;

  const preset = () => ui.presets.find((r) => r.checked)?.value ?? 'original';
  const fmtById = (id) => OUT_FORMATS.find((f) => f.id === id);

  // Opções efetivas da escolha atual.
  function settings(which = preset()) {
    if (which === 'original') return null;
    if (which === 'custom') {
      const fmt = fmtById(ui.format.value) ?? OUT_FORMATS[0];
      return { fmt, res: Number(ui.res.value), bpp: Number(ui.quality.value), fps: Number(ui.fps.value), audio: 96000, suffix: null };
    }
    // Atalhos usam o formato mais compatível que este navegador consegue gerar.
    const fmt = OUT_FORMATS.find((f) => !f.audioOnly && encodable.has(f.id)) ?? OUT_FORMATS[0];
    return { fmt, ...PRESETS[which] };
  }

  function plan(s) {
    if (!src?.duration || !s) return null; // ainda lendo o vídeo
    const audioBps = src.hasAudio ? s.audio : 0;
    if (s.fmt.audioOnly) {
      return { width: 0, height: 0, videoBps: 0, audioBps, bytes: (audioBps / 8) * src.duration };
    }
    const k = Math.min(1, s.res ? s.res / Math.min(src.width, src.height) : 1);
    const width = even(src.width * k);
    const height = even(src.height * k);
    const fps = s.fps || ASSUMED_FPS;
    let videoBps = Math.max(MIN_VIDEO_BPS, width * height * fps * s.bpp * s.fmt.eff);
    // Nunca pede mais bits que o original tinha: o arquivo novo não fica maior à toa.
    if (src.videoBps) videoBps = Math.min(videoBps, Math.max(MIN_VIDEO_BPS, src.videoBps * 0.85));
    return { width, height, videoBps, audioBps, fps: s.fps, bytes: ((videoBps + audioBps) / 8) * src.duration * 1.02 };
  }

  // Personalizado: cada item das listas mostra o tamanho que o arquivo teria com ele
  // (mantendo as outras escolhas), para comparar antes de escolher.
  const CUSTOM_KEYS = { format: 'fmt', res: 'res', quality: 'bpp', fps: 'fps' };
  function labelOptions() {
    const base = settings('custom');
    for (const [sel, key] of Object.entries(CUSTOM_KEYS)) {
      for (const o of ui[sel].options) {
        o.dataset.label ??= o.text;
        const val = key === 'fmt' ? fmtById(o.value) : Number(o.value);
        const p = plan({ ...base, [key]: val });
        o.text = p ? `${o.dataset.label} · ~${fmtSize(p.bytes)}` : o.dataset.label;
      }
    }
  }

  function refresh() {
    const which = preset();
    ui.custom.hidden = which !== 'custom';
    if (!src) return;
    labelOptions();
    ui.est.original.textContent = fmtSize(src.size);
    for (const k of ['small', 'tiny', 'medium', 'custom']) {
      const p = plan(settings(k));
      ui.est[k].textContent = p ? `~${fmtSize(p.bytes)}` : '';
    }
    const p = plan(settings());
    let note = '';
    if (p && p.bytes >= src.size * 0.95) note = 'Esta opção não deixa o arquivo menor que o original. Escolha uma resolução ou qualidade menor.';
    if (p && settings().fmt.audioOnly && !src.hasAudio) note = 'Este vídeo não tem áudio.';
    else if (p && !note && src.hasAudio && settings().fmt.container === 'mp4' && !aacOk) {
      note = 'Neste navegador o áudio do MP4 sai em Opus (o AAC não está disponível aqui). Toca no Chrome, VLC, Android e Windows; alguns aparelhos Apple antigos podem não tocar o som.';
    }
    ui.note.textContent = note;
    ui.note.hidden = !note;
    ui.go.textContent = which === 'original' ? `Baixar original (${fmtSize(src.size)})` : `Gerar e baixar${p ? ` (~${fmtSize(p.bytes)})` : ''}`;
    ui.cancel.textContent = job ? 'Cancelar' : 'Fechar';
    ui.go.disabled = !!job || (which !== 'original' && settings().fmt.audioOnly && !src.hasAudio);
  }

  function setProgress(on, frac = 0, text = '') {
    ui.progress.hidden = !on;
    ui.bar.style.width = `${Math.round(frac * 100)}%`;
    ui.status.textContent = text;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // Lê dimensões, duração e faixas do arquivo (e descobre o que este navegador consegue gerar).
  async function probe(file, id) {
    mb ??= await import(LIB);
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    try {
      const [vt, at, duration] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack(), input.computeDuration()]);
      if (id !== openId) return;
      const width = vt?.displayWidth ?? 0;
      const height = vt?.displayHeight ?? 0;
      const totalBps = duration ? (file.size * 8) / duration : 0;
      src = {
        file, name: src.name, size: file.size, duration, width, height,
        hasVideo: !!vt, hasAudio: !!at, videoBps: vt ? Math.max(0, totalBps - (at ? 128000 : 0)) : 0,
      };
      const tw = even(Math.min(width || 1280, 1280));
      const th = even(Math.min(height || 720, 720));
      const checks = await Promise.all(OUT_FORMATS.map(async (f) => {
        if (f.audioOnly) return [f.id, !!at];
        try { return [f.id, !!vt && await mb.canEncodeVideo(f.video, { width: tw, height: th, bitrate: 1e6 })]; } catch { return [f.id, false]; }
      }));
      aacOk = await mb.canEncodeAudio('aac', { bitrate: 96000 }).catch(() => false);
      if (id !== openId) return;
      encodable = new Set(checks.filter(([, ok]) => ok).map(([fid]) => fid));
      const keep = ui.format.value;
      ui.format.replaceChildren(...OUT_FORMATS.filter((f) => encodable.has(f.id)).map((f) => new Option(f.label, f.id)));
      if (encodable.has(keep)) ui.format.value = keep;
      ui.info.textContent = [vt ? `${width}×${height}` : 'só áudio', fmtDur(duration), fmtSize(file.size)].join(' · ');
      for (const r of ui.presets) r.disabled = r.value !== 'original' && !encodable.size;
      if (!encodable.size) {
        ui.note.textContent = 'Este navegador não consegue converter vídeos (precisa de Chrome ou Edge atualizados). Dá para baixar o original.';
        ui.note.hidden = false;
      }
      refresh();
    } finally {
      input.dispose?.();
    }
  }

  async function convert() {
    const s = settings();
    const p = plan(s);
    const { fmt } = s;
    const input = new mb.Input({ source: new mb.BlobSource(src.file), formats: mb.ALL_FORMATS });
    const target = new mb.BufferTarget();
    const format = fmt.container === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
    const output = new mb.Output({ format, target });
    const audioCodec = fmt.container === 'mp4' && aacOk ? 'aac' : 'opus';
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: fmt.audioOnly ? { discard: true } : {
        codec: fmt.video, width: p.width, height: p.height, fit: 'fill', bitrate: Math.round(p.videoBps),
        ...(p.fps && { frameRate: p.fps }), forceTranscode: true,
      },
      audio: { codec: audioCodec, bitrate: p.audioBps || 96000, forceTranscode: true },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      const why = conversion.discardedTracks.map((d) => d.reason).join(', ');
      throw new Error(`não foi possível converter (${why || 'formato não suportado'})`);
    }
    job = conversion;
    refresh();
    const started = performance.now();
    conversion.onProgress = (frac) => {
      const secs = (performance.now() - started) / 1000;
      const left = frac > 0.03 ? Math.round((secs / frac) * (1 - frac)) : null;
      setProgress(true, frac, `Convertendo… ${Math.round(frac * 100)}%${left != null ? ` · falta ~${fmtDur(left)}` : ''}`);
    };
    try {
      await conversion.execute();
    } finally {
      input.dispose?.();
    }
    const type = fmt.audioOnly ? (fmt.container === 'mp4' ? 'audio/mp4' : 'audio/webm') : `video/${fmt.container}`;
    const ext = fmt.audioOnly ? (fmt.container === 'mp4' ? 'm4a' : 'webm') : fmt.container;
    const blob = new Blob([target.buffer], { type });
    const base = src.name.replace(/\.[^.]+$/, '');
    const suffix = fmt.audioOnly ? 'audio' : `${p.height}p`;
    return { blob, name: `${base}-${suffix}.${ext}`, secs: (performance.now() - started) / 1000 };
  }

  ui.go.addEventListener('click', async () => {
    if (!src || job) return;
    if (preset() === 'original') {
      download(src.file, src.name);
      log('download', { nome: src.name, tipo: 'original', tamanho_bytes: src.size });
      dlg.close();
      return;
    }
    ui.go.disabled = true;
    setProgress(true, 0, 'Preparando…');
    try {
      const out = await convert();
      download(out.blob, out.name);
      setProgress(true, 1, `Pronto: ${fmtSize(out.blob.size)} (era ${fmtSize(src.size)}), em ${fmtDur(out.secs)}. O download começou.`);
      log('download', { nome: out.name, tipo: preset(), formato: settings().fmt.id, tamanho_bytes: out.blob.size, original_bytes: src.size });
    } catch (err) {
      if (job?.canceled || err?.name === 'ConversionCanceledError') setProgress(false);
      else setProgress(true, 0, `Erro: ${err.message ?? err}`);
    } finally {
      job = null;
      refresh();
    }
  });

  const cancelJob = () => { if (job) { job.canceled = true; job.cancel().catch(() => {}); } };
  for (const b of dlg.querySelectorAll('[data-close]')) b.addEventListener('click', () => { cancelJob(); dlg.close(); });
  dlg.addEventListener('cancel', cancelJob); // Esc
  dlg.addEventListener('close', () => { openId += 1; cancelJob(); });
  dlg.addEventListener('change', refresh);

  return {
    // file: Blob/File; name: nome original para o download.
    open(file, name) {
      const id = ++openId;
      src = { file, name, size: file.size, duration: 0 };
      ui.name.textContent = name;
      ui.info.textContent = ' · lendo o vídeo…';
      ui.presets[0].checked = true;
      for (const r of ui.presets) r.disabled = false;
      ui.custom.hidden = true;
      for (const e of Object.values(ui.est)) e.textContent = '';
      ui.est.original.textContent = fmtSize(file.size);
      ui.note.hidden = true;
      setProgress(false);
      ui.go.textContent = `Baixar original (${fmtSize(file.size)})`;
      ui.go.disabled = false;
      src.name = name;
      if (!dlg.open) dlg.showModal();
      probe(file, id).catch((err) => {
        if (id !== openId) return;
        ui.info.textContent = '';
        ui.note.textContent = `Não consegui ler este vídeo para converter (${err.message ?? err}). Dá para baixar o original.`;
        ui.note.hidden = false;
        for (const r of ui.presets) r.disabled = r.value !== 'original';
      });
    },
  };
}
