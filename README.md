# Gravador de telas

Grave a tela, uma janela ou uma aba direto no navegador. Dá para incluir o áudio do sistema, o microfone e a sua câmera dentro do vídeo, com fundo e efeitos. Não precisa de instalação, servidor nem dependências: tudo roda localmente e nada é enviado para a internet.

## Recursos

- **Área de gravação:** tela toda ou só uma parte, desenhada com o mouse: retângulo, quadrado, redondo ou livre (laço). Nas formas redonda e livre, a parte de fora fica preta, branca ou verde (chroma key, para recortar no editor).
- Grava em **MP4** (Chrome/Edge 126+) ou WebM. Feito e testado para Chrome e Edge no computador.
- Áudio da tela/aba e do microfone, misturados numa única faixa
- **Pausar e continuar**, cronômetro e contagem regressiva
- **Câmera dentro do vídeo:** desenhada direto na gravação, sem janela nem moldura. Redonda, quadrada ou retangular, com **legenda** opcional embaixo. Aparece na prévia exatamente onde vai sair no vídeo: **arraste** para qualquer lugar e use a **rodinha do mouse** para o tamanho, inclusive durante a gravação. Em "Opções avançadas" há também a **janela flutuante** (Document Picture-in-Picture), que fica por cima de tudo e serve para você se ver ou mostrar a câmera em outro programa.
- **Tela organizada do seu jeito:** a prévia fica à esquerda e as opções num painel com abas (Área, Câmera, Áudio, Ajustes, Gravações). O painel pode ser recolhido numa faixa de ícones e ter a largura ajustada arrastando a divisória. A altura da prévia muda arrastando a alça embaixo dela, e o botão **Maximizar** faz a prévia ocupar a janela toda. Tudo fica salvo.
- **Marcações sobre a gravação:** botão **Marcar** (tecla **D**) para desenhar na prévia durante a gravação: caneta, marca-texto, ponteiro laser (rastro que some na hora), linha, seta, retângulo, elipse, texto e borracha, com cores, espessuras, desfazer/refazer e tela cheia. Com **Some sozinho** ligado, as marcas desaparecem 3 s depois. Tudo entra no vídeo. O navegador não deixa desenhar por cima de outros programas, então o ideal é gravar outra janela/aba ou usar um segundo monitor.
- **Microfone liga/desliga durante a gravação:** botão na barra de controles ou tecla **M**.
- **Câmera no meio da gravação com prévia:** ao ligar a câmera gravando, ela aparece primeiro só na prévia (contorno amarelo) para ajustar posição, tamanho, fundo e efeito. Só entra no vídeo ao clicar em **Colocar no vídeo**.
- **Escolha de câmera e microfone:** listas "Qual câmera" e "Qual microfone" (a escolha fica salva). Dá para trocar **durante a gravação**, sem cortar o vídeo nem o áudio.
- **Trocar tela durante a gravação:** o botão **Trocar tela** pausa, deixa escolher outra tela, janela ou aba e continua no mesmo arquivo. Se a área for recortada, você marca a área de novo na tela nova. Telas de proporção diferente entram inteiras, sem esticar, com faixas nas sobras.
- **Tudo fica salvo no navegador:** configurações, gravações e histórico continuam lá depois de recarregar. Se a página fechar no meio de uma gravação, o vídeo é **recuperado**. O botão "Exportar histórico (JSON)" baixa configurações, lista de gravações e log de uso.
- **Fundo e efeitos da câmera:** desfoque leve ou forte, fundos prontos (estúdio, pôr do sol, oceano, luzes, verde chroma key), sua própria imagem e filtros (P&B, noir, sépia, vintage, cores vivas, quente, frio, mais claro). Dá para trocar durante a gravação. O recorte usa o [MediaPipe Selfie Segmenter](https://ai.google.dev/edge/mediapipe/solutions/vision/image_segmenter) (Apache-2.0), que fica em `libs/mediapipe` e roda localmente.
- **Formato e tamanho do arquivo:** MP4 (H.264, HEVC, AV1), WebM (VP9, AV1, VP8) ou **só áudio** (M4A, WebM), conforme o navegador suporte. Resolução (original, 1440p, 1080p, 720p, 480p), qualidade (mínima a máxima) e 15/24/30/60 fps, com estimativa de MB por minuto.
- **Baixar menor para compartilhar:** no botão **Baixar**, escolha o original ou uma versão menor (720p, 480p, 1080p ou personalizada, em outro formato ou só o áudio), com o tamanho aproximado de cada opção. Também dá para reduzir um vídeo do computador. A conversão roda localmente com o [Mediabunny](https://mediabunny.dev) (MPL-2.0), em `libs/mediabunny`.
- **Ajuda dentro do app:** um botão **?** em cada parte mostra um resumo rápido. O botão **Ajuda** no topo (ou as teclas **?** e **F1**) abre o guia completo, com passo a passo, exemplos, receitas prontas, atalhos e problemas comuns.
- Várias gravações, cada uma com prévia, botão de baixar e botão de excluir
- A gravação para sozinha quando você clica em "Parar compartilhamento" no navegador
- PWA instalável e com funcionamento offline; tema claro/escuro automático

## Leitor em Voz (extensão + versão web)

Na pasta [`leitor-voz/`](leitor-voz/) fica o **Leitor em Voz**, que lê em voz alta páginas, PDFs (inclusive escaneados, com OCR), imagens e o que você copiou. Tem troca de voz, idioma e velocidade, e traduz o que estiver em outro idioma.

- **No site:** botão **Leitor em voz** no topo do gravador, ou direto em [`/leitor-voz/`](https://soaresnetoh.github.io/gravador-de-telas/leitor-voz/). A versão web funciona sem instalar nada.
- **Extensão para Chrome, Edge e Firefox:** carregue a pasta `leitor-voz/extensao` (passo a passo no [README do leitor](leitor-voz/README.md)).

## Rodar localmente

O app é só arquivos estáticos (HTML, JS e CSS), sem build. O navegador só libera tela, câmera e microfone em `https://` ou em `localhost`, então rode no próprio computador e abra pelo `localhost`.

**Precisa de:** Docker com o compose **ou** Python 3, e Chrome ou Edge no computador.

```sh
# baixe e descompacte (ou git clone) e entre na pasta
unzip gravador-de-telas-main.zip && cd gravador-de-telas-main

./rodar.sh             # com Docker: sobe um nginx em http://localhost:8080 e abre o navegador
                       # sem Docker: usa o servidor do Python na mesma porta
./rodar.sh parar       # para o container
PORTA=9000 ./rodar.sh  # outra porta
```

Sem o script:

```sh
docker compose up -d --build     # http://localhost:8080 (docker compose down para parar)
# ou
python3 -m http.server 8080 --bind 127.0.0.1
```

A infra fica em `docker-compose.yml` e `docker/` (Dockerfile com `nginx:1.27-alpine` e `nginx.conf`, que entrega `.mjs`, `.wasm` e `.webmanifest` com o tipo certo). A porta fica presa ao `127.0.0.1`. Para abrir de outra máquina da rede, coloque o app atrás de um HTTPS (proxy com certificado): sem ele, o navegador bloqueia a captura.

## Publicar

O site é publicado pelo GitHub Pages a partir da branch `main`. Para a configuração inicial completa (repositório, chave SSH, Pages), veja **[PUBLICAR.md](PUBLICAR.md)**. Para publicar uma atualização:

```sh
git add -A && git commit -m "descrição da mudança"
./publicar.sh          # pergunta patch/minor/major, cria a tag vX.Y.Z, gitleaks + envio sem --force
```

A versão publicada aparece ao lado do nome do app (`version.js`, gerado pelo script). Uma cópia local não publicada aparece como **dev**.

## Limitações do navegador

- **Áudio do sistema:** no Chrome, só Windows e ChromeOS capturam o áudio da tela inteira. No Linux e no macOS dá para capturar só o áudio de **abas**. O Firefox não captura áudio do sistema.
- **Celular:** os navegadores móveis não oferecem captura de tela.
- Durante a gravação, o vídeo fica na memória e também é guardado no navegador. Gravações muito longas (horas) consomem bastante RAM e espaço em disco. Baixe as importantes: limpar os dados do site apaga o que está guardado.

## Licença

[MIT](LICENSE): você pode usar, copiar, alterar e redistribuir, inclusive para uso comercial, **desde que mantenha o aviso de autoria com a fonte original** (https://github.com/soaresnetoh/gravador-de-telas). O MediaPipe, em `libs/mediapipe`, segue a licença Apache-2.0, e o Mediabunny, em `libs/mediabunny`, a MPL-2.0.
