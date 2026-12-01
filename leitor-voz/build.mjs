// Build do Leitor em Voz: gera extensao/ (Chrome, Edge e Firefox — e versão web no GitHub Pages),
// copiando as bibliotecas de node_modules e gerando os ícones PNG.
// Uso: node build.mjs [--no-zip]
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROOT = dirname(fileURLToPath(import.meta.url));
const NM = join(ROOT, 'node_modules');
const SRC = join(ROOT, 'src');
const DIST = join(ROOT, 'dist');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
// Página do leitor no GitHub Pages: a extensão busca HOMEPAGE + 'versao.json' para saber se há versão nova.
const HOMEPAGE = 'https://soaresnetoh.github.io/gravador-de-telas/leitor-voz/';

/** Lê a seção da versão atual no CHANGELOG.md ("## 1.2.3 — AAAA-MM-DD" + itens "- ..."). */
function novidades(versao) {
  const md = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
  const secoes = md.split(/^## /m).slice(1);
  const secao = secoes.find((s) => s.startsWith(versao + ' ') || s.startsWith(versao + '\n'));
  if (!secao) throw new Error(`CHANGELOG.md não tem a seção "## ${versao} — data". Use: npm run versao -- patch "o que mudou"`);
  const [cabeca, ...linhas] = secao.split('\n');
  const data = (cabeca.match(/\d{4}-\d{2}-\d{2}/) || [''])[0];
  return { data, itens: linhas.filter((l) => /^\s*[-*] /.test(l)).map((l) => l.replace(/^\s*[-*] /, '').trim()) };
}

// ---------- bibliotecas de terceiros (tudo local: nada é baixado em tempo de uso) ----------
function copiarVendor(destino) {
  const v = join(destino, 'vendor');
  const cp = (de, para) => { mkdirSync(dirname(join(v, para)), { recursive: true }); cpSync(join(NM, de), join(v, para), { recursive: true }); };

  cp('@mozilla/readability/Readability.js', 'readability/Readability.js');

  cp('pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs');
  cp('pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs');
  for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cp(`pdfjs-dist/${d}`, `pdfjs/${d}`);

  cp('tesseract.js/dist/tesseract.min.js', 'tesseract/tesseract.min.js');
  cp('tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js');
  // Só os núcleos LSTM (o modo usado) — o worker escolhe simd/relaxedsimd conforme a CPU.
  // Os .wasm.js já trazem o wasm embutido; os .wasm soltos não são carregados.
  for (const f of readdirSync(join(NM, 'tesseract.js-core'))) {
    if (/^tesseract-core.*lstm\.wasm\.js$/.test(f)) cp(`tesseract.js-core/${f}`, `tesseract-core/${f}`);
  }
  for (const lang of ['por', 'eng', 'spa', 'fra', 'deu', 'ita']) {
    cp(`@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`, `tessdata/${lang}.traineddata.gz`);
  }
}

// ---------- ícones PNG gerados por código (sem dependências) ----------
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const chunk = (tipo, dados) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
    const td = Buffer.concat([Buffer.from(tipo), dados]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Forma em coordenadas 0..1: quadrado arredondado azul + alto-falante e ondas brancas.
function forma(u, v) {
  const r = 0.22, dx = Math.max(Math.abs(u - 0.5) - (0.5 - r), 0), dy = Math.max(Math.abs(v - 0.5) - (0.5 - r), 0);
  if (dx * dx + dy * dy > r * r) return 0; // fora
  const cx = u - 0.5, cy = v - 0.5;
  const corpo = u > 0.2 && u < 0.34 && Math.abs(cy) < 0.1;
  const cone = u >= 0.34 && u < 0.52 && Math.abs(cy) < 0.1 + (u - 0.34) * 1.0;
  const d = Math.hypot(u - 0.5, cy), ang = Math.abs(Math.atan2(cy, u - 0.5));
  const onda = ang < 0.8 && ((d > 0.13 && d < 0.19) || (d > 0.25 && d < 0.31)) && u > 0.52;
  void cx;
  return corpo || cone || onda ? 2 : 1;
}
function icone(size) {
  const S = 4; // supersampling
  return png(size, (x, y) => {
    let fundo = 0, branco = 0;
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const f = forma((x + (i + 0.5) / S) / size, (y + (j + 0.5) / S) / size);
      if (f === 1) fundo++; else if (f === 2) branco++;
    }
    const n = S * S, a = (fundo + branco) / n;
    if (!a) return [0, 0, 0, 0];
    const t = branco / (fundo + branco);
    const mix = (c1, c2) => Math.round(c1 * (1 - t) + c2 * t);
    return [mix(0x25, 255), mix(0x63, 255), mix(0xeb, 255), Math.round(a * 255)];
  });
}

// ---------- manifest único (Chrome, Edge e Firefox) ----------
// Cada navegador ignora as chaves do outro (só mostra um aviso):
//   Chrome/Edge: background.service_worker + side_panel   | Firefox: background.scripts + sidebar_action
function manifest() {
  return {
    manifest_version: 3,
    name: 'Leitor em Voz',
    version: pkg.version,
    description: 'Lê em voz alta páginas, PDFs, imagens (OCR) e o que você copiou. Vozes do navegador e vozes neurais do Edge.',
    icons: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png', 128: 'icons/128.png' },
    action: { default_title: 'Leitor em Voz', default_icon: { 16: 'icons/16.png', 32: 'icons/32.png' } },
    permissions: ['contextMenus', 'storage', 'scripting', 'activeTab', 'clipboardRead', 'alarms', 'sidePanel'],
    homepage_url: HOMEPAGE,
    host_permissions: ['<all_urls>'],
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    commands: {
      ler: { suggested_key: { default: 'Alt+Shift+L' }, description: 'Ler a seleção (ou a página inteira)' },
      pausar: { suggested_key: { default: 'Alt+Shift+P' }, description: 'Pausar / continuar a leitura' },
      clipboard: { suggested_key: { default: 'Alt+Shift+C' }, description: 'Ler o que está copiado' },
    },
    background: { service_worker: 'background.js', scripts: ['background.js'] },
    side_panel: { default_path: 'player.html' },
    sidebar_action: { default_panel: 'player.html', default_title: 'Leitor em Voz', default_icon: 'icons/32.png', open_at_install: false },
    browser_specific_settings: {
      gecko: {
        id: 'leitor-voz@soaresnetoh.github.io',
        strict_min_version: '140.0',
        // Exigido pelo addons.mozilla.org: a extensão não envia dados ao desenvolvedor nem a terceiros
        // (o texto só vai para os servidores de voz/tradução que o próprio usuário configura).
        data_collection_permissions: { required: ['none'] },
      },
    },
  };
}

// ---------- build ----------
// extensao/ é versionada no git: é ela que se carrega no navegador e que o GitHub Pages
// publica como versão web (extensao/player.html). dist/ (zip para a loja) fica fora do git.
const OUT = join(ROOT, 'extensao');
const semZip = process.argv.includes('--no-zip');
rmSync(OUT, { recursive: true, force: true });
cpSync(SRC, OUT, { recursive: true });
copiarVendor(OUT);
mkdirSync(join(OUT, 'icons'), { recursive: true });
for (const s of [16, 32, 48, 128]) writeFileSync(join(OUT, 'icons', `${s}.png`), icone(s));
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest(), null, 2) + '\n');
console.log('ok: extensao/');

// versao.json (publicado no Pages): versão atual + novidades. A extensão compara com a instalada.
const nov = novidades(pkg.version);
writeFileSync(join(ROOT, 'versao.json'), JSON.stringify({
  versao: pkg.version,
  publicado: nov.data,
  novidades: nov.itens,
  pagina: HOMEPAGE,
  comoAtualizar: HOMEPAGE + '#atualizar',
}, null, 2) + '\n');
console.log(`ok: versao.json (${pkg.version}, ${nov.itens.length} novidades)`);
if (!semZip && existsSync('/usr/bin/zip')) {
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  const zip = join(DIST, `leitor-voz-${pkg.version}.zip`);
  execFileSync('zip', ['-qr', zip, '.'], { cwd: OUT });
  console.log(`ok: dist/leitor-voz-${pkg.version}.zip (para enviar à loja do Chrome/Edge ou ao addons.mozilla.org)`);
}
