// OCR local com Tesseract.js (nada sai do computador). O worker é criado sob demanda e reaproveitado.
import { juntarLinhas } from './texto.js';
import { url } from './plataforma.js';


let carregando; // Promise do script
let worker = null;
let idiomaAtual = null;
let progresso = null; // callback da tarefa atual

function carregarScript() {
  carregando ??= new Promise((ok, erro) => {
    const s = document.createElement('script');
    s.src = url('vendor/tesseract/tesseract.min.js');
    s.onload = ok;
    s.onerror = () => erro(new Error('Falha ao carregar o Tesseract'));
    document.head.appendChild(s);
  });
  return carregando;
}

async function obterWorker(idioma) {
  await carregarScript();
  if (worker && idiomaAtual === idioma) return worker;
  if (worker) { await worker.terminate(); worker = null; }
  worker = await globalThis.Tesseract.createWorker(idioma.split('+'), 1 /* LSTM */, {
    workerPath: url('vendor/tesseract/worker.min.js'),
    corePath: url('vendor/tesseract-core'),
    langPath: url('vendor/tessdata'),
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
    logger: (m) => { if (m.status === 'recognizing text') progresso?.(m.progress); },
  });
  idiomaAtual = idioma;
  return worker;
}

/** Reconhece o texto de uma imagem (Blob, File, canvas ou URL). */
export async function reconhecer(imagem, { idioma = 'por', aoProgresso } = {}) {
  const w = await obterWorker(idioma);
  progresso = aoProgresso;
  try {
    const { data } = await w.recognize(imagem);
    return juntarLinhas(data.text || '');
  } finally {
    progresso = null;
  }
}

export async function encerrarOcr() {
  if (worker) await worker.terminate();
  worker = null;
  idiomaAtual = null;
}
