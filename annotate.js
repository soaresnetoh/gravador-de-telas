// Marcações sobre a gravação, no estilo das anotações de reunião: caneta, marca-texto,
// ponteiro laser, linha, seta, retângulo, elipse, texto e borracha. Qualquer marca pode
// "sumir sozinha" alguns segundos depois de desenhada.
//
// O desenho é feito numa camada sobre a prévia (que é o próprio vídeo gravado) e entra no
// vídeo pelo draw(ctx, W, H), chamado a cada quadro da gravação. Os pontos ficam em
// coordenadas 0–1 do quadro, então a marca sai no mesmo lugar em qualquer resolução.

export const TOOLS = {
  pen: { label: 'Caneta', key: 'p' },
  highlighter: { label: 'Marca-texto', key: 'h' },
  laser: { label: 'Ponteiro laser', key: 'l' },
  line: { label: 'Linha', key: 'i' },
  arrow: { label: 'Seta', key: 'a' },
  rect: { label: 'Retângulo', key: 'r' },
  ellipse: { label: 'Elipse', key: 'o' },
  text: { label: 'Texto', key: 't' },
  eraser: { label: 'Borracha', key: 'e' },
};

export const COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#a855f7', '#ffffff', '#111111'];

// Espessura e fonte como fração da menor dimensão do vídeo (1080p: médio ≈ 6,5 px e fonte ≈ 54 px).
const SIZES = { 1: { line: 0.003, font: 0.035 }, 2: { line: 0.006, font: 0.05 }, 3: { line: 0.012, font: 0.075 } };
const HIGHLIGHT_ALPHA = 0.35;
const HIGHLIGHT_WIDTH = 4; // marca-texto = 4× a espessura da caneta
const FADE_AFTER = 3000; // "some sozinho": a marca fica 3 s...
const FADE_MS = 700; // ...e esmaece em 0,7 s
const LASER_MS = 700; // rastro do laser
const HISTORY = 100;

const isFree = (t) => t === 'pen' || t === 'highlighter';
const isShape = (t) => t === 'line' || t === 'arrow' || t === 'rect' || t === 'ellipse';

export function createAnnotator(layer) {
  let marks = []; // marcas prontas (não mudam depois de terminadas)
  let undoStack = [];
  let redoStack = [];
  let current = null; // marca sendo desenhada
  let laser = []; // rastro do ponteiro laser: { x, y, t }
  let version = 0; // muda a cada alteração; o vídeo redesenha quando difere de drawnVersion
  let drawnVersion = -1;
  let textBox = null;
  const opts = { tool: 'pen', color: COLORS[0], size: 2, fade: false };
  let onChange = () => {};

  const touch = () => { version += 1; onChange(); };
  const rect = () => layer.getBoundingClientRect();
  const toPoint = (e) => {
    const r = rect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  function commit(next) {
    undoStack.push(marks);
    if (undoStack.length > HISTORY) undoStack.shift();
    redoStack = [];
    marks = next;
    touch();
  }

  function newMark(type, pts, extra = {}) {
    return { type, color: opts.color, size: opts.size, pts, born: performance.now(), expires: null, fade: opts.fade, ...extra };
  }

  function finishMark(m) {
    if (m.fade) m.expires = performance.now() + FADE_AFTER;
    commit([...marks, m]);
  }

  // Shift: linha/seta em ângulos de 45°, retângulo vira quadrado e elipse vira círculo.
  function constrain(type, a, b) {
    const r = rect();
    let dx = (b.x - a.x) * r.width;
    let dy = (b.y - a.y) * r.height;
    if (type === 'line' || type === 'arrow') {
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const len = Math.hypot(dx, dy);
      dx = Math.cos(ang) * len;
      dy = Math.sin(ang) * len;
    } else {
      const s = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * s;
      dy = Math.sign(dy || 1) * s;
    }
    return { x: a.x + dx / r.width, y: a.y + dy / r.height };
  }

  // ---------- borracha ----------

  function distToSegment(p, a, b) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len)) : 0;
    return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
  }

  // Tudo em pixels da camada, para a tolerância ser igual em qualquer proporção.
  function hits(m, p, r) {
    const min = Math.min(r.width, r.height);
    const px = (q) => ({ x: q.x * r.width, y: q.y * r.height });
    const P = px(p);
    const pts = m.pts.map(px);
    const lw = SIZES[m.size].line * min * (m.type === 'highlighter' ? HIGHLIGHT_WIDTH : 1);
    const tol = Math.max(10, lw / 2 + 6);
    if (m.type === 'text') {
      const fs = SIZES[m.size].font * min;
      const w = Math.max(fs, m.text.length * fs * 0.6);
      return P.x >= pts[0].x - tol && P.x <= pts[0].x + w + tol && P.y >= pts[0].y - tol && P.y <= pts[0].y + fs * 1.2 + tol;
    }
    if (m.type === 'rect' || m.type === 'ellipse') {
      const [a, b] = pts;
      return P.x >= Math.min(a.x, b.x) - tol && P.x <= Math.max(a.x, b.x) + tol
        && P.y >= Math.min(a.y, b.y) - tol && P.y <= Math.max(a.y, b.y) + tol;
    }
    if (pts.length === 1) return Math.hypot(P.x - pts[0].x, P.y - pts[0].y) <= tol;
    for (let i = 1; i < pts.length; i++) if (distToSegment(P, pts[i - 1], pts[i]) <= tol) return true;
    return false;
  }

  let erasing = null; // marcas apagadas neste arraste (um desfazer só)
  function eraseAt(p) {
    const r = rect();
    const keep = marks.filter((m) => !hits(m, p, r));
    if (keep.length === marks.length) return;
    if (!erasing) { erasing = true; commit(keep); } else { marks = keep; touch(); }
  }

  // ---------- texto ----------

  function openText(p) {
    const r = rect();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ann-text';
    input.setAttribute('aria-label', 'Texto da marcação (Enter confirma, Esc cancela)');
    const fs = SIZES[opts.size].font * Math.min(r.width, r.height);
    Object.assign(input.style, { left: `${p.x * r.width}px`, top: `${p.y * r.height}px`, fontSize: `${fs}px`, color: opts.color });
    layer.append(input);
    textBox = { input, p, color: opts.color, size: opts.size, fade: opts.fade };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation(); // atalhos (P, H, M...) não valem enquanto digita
      if (e.key === 'Enter') { e.preventDefault(); closeText(true); }
      else if (e.key === 'Escape') { e.preventDefault(); closeText(false); }
    });
    input.addEventListener('blur', () => closeText(true));
    input.focus(); // o pointerdown já cancelou o foco padrão, então o foco fica no campo
  }

  function closeText(save) {
    if (!textBox) return;
    const { input, p, color, size, fade } = textBox;
    textBox = null;
    const text = input.value.trim();
    input.remove();
    if (save && text) {
      const m = { type: 'text', text, color, size, fade, pts: [p], born: performance.now(), expires: null };
      finishMark(m);
    }
  }

  // ---------- ponteiro ----------

  let pointerId = null;
  layer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target !== layer) return;
    e.preventDefault();
    const p = toPoint(e);
    if (textBox) { closeText(true); return; } // clicar fora confirma o texto
    if (opts.tool === 'text') { openText(p); return; }
    try { layer.setPointerCapture(e.pointerId); } catch { /* segue sem captura */ }
    pointerId = e.pointerId;
    if (opts.tool === 'eraser') { erasing = null; eraseAt(p); return; }
    if (opts.tool === 'laser') { laser.push({ ...p, t: performance.now() }); touch(); return; }
    current = newMark(opts.tool, isShape(opts.tool) ? [p, p] : [p]);
    touch();
  });

  layer.addEventListener('pointermove', (e) => {
    const p = toPoint(e);
    // O laser segue o mouse mesmo sem clicar, como um ponteiro de apresentação.
    if (opts.tool === 'laser') { laser.push({ ...p, t: performance.now() }); touch(); return; }
    if (e.pointerId !== pointerId) return;
    if (opts.tool === 'eraser') { eraseAt(p); return; }
    if (!current) return;
    if (isShape(current.type)) {
      current.pts[1] = e.shiftKey ? constrain(current.type, current.pts[0], p) : p;
    } else {
      const last = current.pts[current.pts.length - 1];
      const r = rect();
      if (Math.hypot((p.x - last.x) * r.width, (p.y - last.y) * r.height) < 1.5) return; // ignora tremidas
      current.pts.push(p);
    }
    touch();
  });

  const endPointer = (e) => {
    if (e.pointerId !== pointerId) return;
    pointerId = null;
    erasing = null;
    const m = current;
    current = null;
    if (!m) return;
    const [a, b] = m.pts;
    const r = rect();
    // Clique simples com forma (sem arrastar) não cria nada; com caneta vira um ponto.
    if (isShape(m.type) && Math.hypot((b.x - a.x) * r.width, (b.y - a.y) * r.height) < 4) { touch(); return; }
    finishMark(m);
  };
  layer.addEventListener('pointerup', endPointer);
  layer.addEventListener('pointercancel', endPointer);
  layer.addEventListener('pointerleave', () => { if (opts.tool === 'laser') touch(); });

  // ---------- desenho no vídeo ----------

  function alphaOf(m, now) {
    if (!m.expires || now < m.expires) return 1;
    return Math.max(0, 1 - (now - m.expires) / FADE_MS);
  }

  function pathFree(ctx, pts, W, H) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x * W, pts[0].y * H);
    if (pts.length === 1) { ctx.lineTo(pts[0].x * W + 0.01, pts[0].y * H); return; }
    // Curva suave passando pelos pontos médios (sem "quinas" de mouse rápido).
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = ((pts[i].x + pts[i + 1].x) / 2) * W;
      const my = ((pts[i].y + pts[i + 1].y) / 2) * H;
      ctx.quadraticCurveTo(pts[i].x * W, pts[i].y * H, mx, my);
    }
    const end = pts[pts.length - 1];
    ctx.lineTo(end.x * W, end.y * H);
  }

  function drawMark(ctx, m, W, H, min, now) {
    const a = alphaOf(m, now);
    if (a <= 0) return;
    const lw = SIZES[m.size].line * min;
    ctx.globalAlpha = a;
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    ctx.lineWidth = lw;
    if (m.type === 'pen') {
      pathFree(ctx, m.pts, W, H);
      ctx.stroke();
    } else if (m.type === 'highlighter') {
      ctx.globalAlpha = a * HIGHLIGHT_ALPHA;
      ctx.lineWidth = lw * HIGHLIGHT_WIDTH;
      ctx.lineCap = 'butt';
      pathFree(ctx, m.pts, W, H);
      ctx.stroke();
      ctx.lineCap = 'round';
    } else if (m.type === 'line' || m.type === 'arrow') {
      const [p, q] = m.pts;
      const x1 = p.x * W; const y1 = p.y * H; const x2 = q.x * W; const y2 = q.y * H;
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(lw * 5, min * 0.025);
      // A linha da seta termina antes da ponta, para a ponta ficar fina.
      const endX = m.type === 'arrow' ? x2 - Math.cos(ang) * head * 0.6 : x2;
      const endY = m.type === 'arrow' ? y2 - Math.sin(ang) * head * 0.6 : y2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(endX, endY);
      ctx.stroke();
      if (m.type === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - Math.cos(ang - 0.45) * head, y2 - Math.sin(ang - 0.45) * head);
        ctx.lineTo(x2 - Math.cos(ang + 0.45) * head, y2 - Math.sin(ang + 0.45) * head);
        ctx.closePath();
        ctx.fill();
      }
    } else if (m.type === 'rect') {
      const [p, q] = m.pts;
      ctx.strokeRect(Math.min(p.x, q.x) * W, Math.min(p.y, q.y) * H, Math.abs(q.x - p.x) * W, Math.abs(q.y - p.y) * H);
    } else if (m.type === 'ellipse') {
      const [p, q] = m.pts;
      ctx.beginPath();
      ctx.ellipse(((p.x + q.x) / 2) * W, ((p.y + q.y) / 2) * H, (Math.abs(q.x - p.x) / 2) * W, (Math.abs(q.y - p.y) / 2) * H, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (m.type === 'text') {
      const fs = SIZES[m.size].font * min;
      ctx.font = `700 ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.textBaseline = 'top';
      // Contorno em contraste para ler sobre qualquer fundo.
      ctx.lineWidth = Math.max(2, fs * 0.14);
      ctx.strokeStyle = isLight(m.color) ? 'rgb(0 0 0 / 75%)' : 'rgb(255 255 255 / 85%)';
      const x = m.pts[0].x * W;
      const y = m.pts[0].y * H + fs * 0.1;
      ctx.strokeText(m.text, x, y);
      ctx.fillText(m.text, x, y);
    }
  }

  function drawLaser(ctx, W, H, min, now) {
    laser = laser.filter((p) => now - p.t < LASER_MS);
    if (!laser.length) return;
    const lw = Math.max(SIZES[opts.size].line * min * 1.6, min * 0.006);
    ctx.shadowColor = opts.color;
    ctx.shadowBlur = lw * 2.5;
    ctx.strokeStyle = opts.color;
    ctx.fillStyle = opts.color;
    for (let i = 1; i < laser.length; i++) {
      const k = 1 - (now - laser[i].t) / LASER_MS;
      ctx.globalAlpha = k;
      ctx.lineWidth = lw * (0.35 + 0.65 * k);
      ctx.beginPath();
      ctx.moveTo(laser[i - 1].x * W, laser[i - 1].y * H);
      ctx.lineTo(laser[i].x * W, laser[i].y * H);
      ctx.stroke();
    }
    const head = laser[laser.length - 1];
    ctx.globalAlpha = 1 - (now - head.t) / LASER_MS;
    ctx.beginPath();
    ctx.arc(head.x * W, head.y * H, lw * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  function prune(now) {
    const alive = marks.filter((m) => !m.expires || now < m.expires + FADE_MS);
    if (alive.length !== marks.length) marks = alive; // marcas que sumiram não entram no desfazer
  }

  function draw(ctx, W, H) {
    const now = performance.now();
    prune(now);
    if (marks.length || current || laser.length) {
      const min = Math.min(W, H);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const m of marks) drawMark(ctx, m, W, H, min, now);
      if (current) drawMark(ctx, current, W, H, min, now);
      drawLaser(ctx, W, H, min, now);
      ctx.restore();
    }
    drawnVersion = version;
  }

  // Com a tela parada o navegador quase não manda quadros: o gravador pergunta isto para
  // redesenhar o último quadro quando uma marca muda, esmaece ou o laser se move.
  function needsRepaint() {
    if (version !== drawnVersion || laser.length) return true;
    return marks.some((m) => m.expires);
  }

  // Marcas que já sumiram sozinhas não voltam; um passo que só mexeria nelas é pulado,
  // para o Ctrl+Z sempre ter efeito visível.
  const visible = (list, now) => list.filter((m) => !m.expires || now < m.expires + FADE_MS);
  const same = (a, b) => a.length === b.length && a.every((m, i) => m === b[i]);
  function step(from, to) {
    const now = performance.now();
    const before = visible(marks, now);
    while (from.length) {
      to.push(marks);
      marks = visible(from.pop(), now);
      if (!same(marks, before)) break;
    }
    touch();
  }
  function undo() { closeText(false); step(undoStack, redoStack); }
  function redo() { step(redoStack, undoStack); }

  function clear() {
    closeText(false);
    if (marks.length) commit([]);
  }

  // Fim da gravação: apaga tudo, inclusive o histórico.
  function reset() {
    closeText(false);
    marks = [];
    undoStack = [];
    redoStack = [];
    current = null;
    laser = [];
    touch();
  }

  return {
    draw,
    needsRepaint,
    undo,
    redo,
    clear,
    reset,
    cancelText: () => closeText(false),
    get editingText() { return !!textBox; },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
    get hasMarks() { return marks.length > 0; },
    get options() { return { ...opts }; },
    set(o) {
      if (o.tool && o.tool !== opts.tool) { closeText(true); laser = []; }
      Object.assign(opts, o);
      layer.dataset.tool = opts.tool;
      onChange();
    },
    onChange(fn) { onChange = fn; },
  };
}

function isLight(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255; const g = (n >> 8) & 255; const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}
