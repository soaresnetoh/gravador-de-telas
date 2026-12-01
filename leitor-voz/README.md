# Leitor em Voz

Extensão para **Chrome, Edge e Firefox**, com versão web, que lê em voz alta:

- **Páginas web**: a seleção ou o artigo principal, sem menus nem rodapés (Readability)
- **PDFs**: a aba aberta, um link clicado ou um arquivo local. Páginas escaneadas passam por **OCR automático**
- **Imagens**: botão direito → *Ler o texto desta imagem*, colar um print (Ctrl+V) ou arrastar o arquivo
- **O que você copiou**: botão **📋 Copiado** ou atalho `Alt+Shift+C`. Funciona com texto e com imagem

Ainda dá para **trocar a voz e o idioma** no topo do painel e **traduzir** o que estiver em outro idioma.

- **Página no site:** https://soaresnetoh.github.io/gravador-de-telas/leitor-voz/
- **Versão web:** https://soaresnetoh.github.io/gravador-de-telas/leitor-voz/extensao/player.html (lê o copiado, PDF, imagem e texto; ler outras abas exige a extensão)

OCR e PDF rodam **no computador**: Tesseract.js e pdf.js locais, nada vai para terceiros.

## Voz, idioma e tradução

No topo do painel: **Motor · Idioma · 🌐 · Voz · 🔊**

- **Idioma:** filtra as vozes daquele idioma e lembra a última voz escolhida em cada um. Trocar no meio da leitura continua da mesma frase.
- **🌐 Tradução** (ligada por padrão): o que estiver **em outro idioma** é traduzido para o idioma escolhido.
  - A decisão é **por parágrafo e pela maioria**. Um texto em português com palavras soltas em inglês ("o merge do pull request") **não é traduzido**. Um parágrafo inteiro em inglês no meio de um texto em português, sim.
  - Parágrafos curtos demais para detectar seguem o idioma predominante.
  - Ao trocar o idioma, o documento é retraduzido a partir do original.
  - **Motores:** primeiro o **tradutor embutido do Chrome** (Chrome 138+, roda no computador; na 1ª vez de cada par de idiomas ele baixa o modelo). Sem ele, por exemplo no Firefox, usa o **LibreTranslate** local.
- **Idioma do OCR:** automático, segue o idioma da voz. Reconhece português, inglês, espanhol, francês, alemão e italiano.

| Motor de voz | Onde funciona | Vozes |
|---|---|---|
| **Navegador** | todos | No **Microsoft Edge** vêm as vozes neurais *"Microsoft Francisca/Antonio/Thalita Online (Natural)"*. No Chrome, *Google português do Brasil*. No Firefox, as vozes do sistema |
| **Edge neural** | todos | Vozes neurais da Microsoft através do servidor [openai-edge-tts](https://github.com/travisvn/openai-edge-tts) |

### Servidores locais (opcionais)

```bash
cd leitor-voz
docker compose up -d                   # vozes do Edge (:5050) + tradução LibreTranslate (:5000)
docker compose up -d openai-edge-tts   # só as vozes
docker compose up -d libretranslate    # só a tradução (1ª subida baixa os modelos)
```

Os dois ficam presos a `127.0.0.1`, só para esta máquina. As URLs e chaves ficam em **⚙️ Voz e configurações**, cada um com o botão **Testar**. Se você já tem um openai-edge-tts em outro servidor, use a URL dele.

> Se a Microsoft começar a responder 403 nas vozes: `docker compose build --no-cache openai-edge-tts && docker compose up -d`. A imagem local atualiza o edge-tts, porque a oficial ainda vem com uma versão que leva 403.

## Instalar a extensão

A pasta **`leitor-voz/extensao/`** é a extensão pronta, com um único `manifest.json` que serve aos três navegadores.

**Chrome / Edge**
1. Baixe o repositório ([zip](https://github.com/soaresnetoh/gravador-de-telas/archive/refs/heads/main.zip)) e descompacte
2. Abra `chrome://extensions` (ou `edge://extensions`) e ligue o **Modo do desenvolvedor**
3. Clique em **Carregar sem compactação** e escolha `leitor-voz/extensao`
4. Opcional, para PDFs locais (`file://`): em *Detalhes*, ligue **Permitir acesso a URLs de arquivo**

O Chrome vai mostrar avisos de chaves desconhecidas (`sidebar_action`, `background.scripts`, `browser_specific_settings`). São as chaves do Firefox, e é normal.

**Firefox** (140 ou superior)
- `about:debugging#/runtime/this-firefox` → **Carregar extensão temporária** → `leitor-voz/extensao/manifest.json`. Ela some ao fechar o Firefox
- Para instalar de vez, assine (grátis, canal não listado): `./assinar-firefox.sh` gera `dist/leitor-voz-<versão>.xpi`. Passo a passo em [ASSINAR-FIREFOX.md](ASSINAR-FIREFOX.md)

## Uso

| Ação | Como |
|---|---|
| Abrir o painel | ícone da extensão |
| Ler seleção ou página | botão direito → *Ler…*, **📄 Página** ou `Alt+Shift+L` |
| Ler o que copiou | **📋 Copiado**, `Alt+Shift+C`, ou Ctrl+V no painel |
| Ler uma página pelo endereço | **🔗 Link**. Na versão web, sites que bloqueiam podem passar pelo r.jina.ai, se você marcar a opção |
| PDF ou imagem do computador | **📂 Arquivo** ou arraste para o painel |
| Tocar / pausar | `espaço`, `Alt+Shift+P` em qualquer aba, ou as teclas de mídia |
| Frase anterior / próxima | `←` / `→`, ou clique na frase |

Os atalhos podem ser trocados em `chrome://extensions/shortcuts`. A extensão lembra onde você parou.

## Versões e atualização

A versão do leitor é **independente da do gravador** e fica em `package.json`. As novidades ficam em [CHANGELOG.md](CHANGELOG.md).

- **Publicar uma versão nova:**
  ```bash
  cd leitor-voz
  npm run versao -- patch "Corrige X"        # ou minor (recurso novo) / major
  git add -A && git commit -m "Leitor em Voz 1.1.1"
  cd .. && ./publicar.sh                     # publica no site junto com o gravador
  ./leitor-voz/assinar-firefox.sh            # opcional: .xpi assinado desta versão
  ```
- **Arquivo de versão no site:** o build gera `versao.json` (versão, data e novidades), que o Pages publica em `…/leitor-voz/versao.json`.
- **Verificação na extensão:** ela consulta esse arquivo ao instalar, ao abrir o navegador e a cada 6 horas. Também dá para clicar em **Verificar atualização**, em ⚙️. Havendo versão nova, aparece o selo **↑** no ícone e um aviso no painel com as novidades e o link de [como atualizar](https://soaresnetoh.github.io/gravador-de-telas/leitor-voz/#atualizar).
- **Versão web:** já é sempre a mais recente.

## Desenvolvimento

```bash
cd leitor-voz
npm install
npm run build      # regenera extensao/ (fonte em src/ + bibliotecas) e dist/*.zip
```

**Edite em `src/` e rode o build.** A pasta `extensao/` é gerada, mas vai versionada no git, porque o GitHub Pages publica a versão web direto dela.

```
src/
  background.js      menus, atalhos, abre o painel
  player.html/css/js painel: fontes, leitura, destaque, voz/idioma/tradução
  lib/plataforma.js  extensão × página web (armazenamento, URLs)
  lib/texto.js       limpeza e divisão em frases
  lib/idioma.js      detecção de idioma local (por parágrafo / predominante)
  lib/traducao.js    tradutor do Chrome → LibreTranslate
  lib/extrair.js     extração de páginas (Readability)
  lib/pdf.js         pdf.js + OCR das páginas sem texto
  lib/ocr.js         Tesseract.js local
  lib/vozes.js       Web Speech API e openai-edge-tts
build.mjs            copia bibliotecas, gera ícones, manifest e versao.json
versao.mjs           sobe a versão (semver) + CHANGELOG + build
assinar-firefox.sh   assina o .xpi no addons.mozilla.org
docker-compose.yml   servidores locais de voz e tradução
```

## Limitações

- O **Google Docs** desenha o texto em canvas: baixe como PDF ou copie
- **Páginas internas** (`chrome://`, loja de extensões) são bloqueadas pelo navegador
- **Tradução automática** só para os idiomas detectáveis (pt, en, es, fr, de, it, ja, zh, ko, ru e outros por alfabeto) e suportados pelo motor de tradução
- Nas **vozes do navegador**, mudar velocidade e volume vale a partir da próxima frase. No motor do Edge, a mudança é imediata

Bibliotecas: [Tesseract.js](https://github.com/naptha/tesseract.js), [pdf.js](https://github.com/mozilla/pdf.js) e [Readability](https://github.com/mozilla/readability), todas Apache-2.0.
