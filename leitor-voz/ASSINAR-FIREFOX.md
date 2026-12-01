# Assinar a extensão para o Firefox

O Firefox só instala de vez extensões **assinadas pela Mozilla**. Sem assinatura, ela entra como "temporária" e some ao fechar o navegador. A assinatura é **grátis**: no canal **não listado**, a extensão não aparece na loja, só instala quem tiver o arquivo `.xpi`, e a aprovação é automática, em poucos minutos.

## Uma vez só: credenciais da API do addons.mozilla.org

1. Entre (ou crie uma conta) em https://addons.mozilla.org e aceite o *Developer Agreement* em https://addons.mozilla.org/developers/.
2. Gere as chaves em https://addons.mozilla.org/pt-BR/developers/addon/api/key/ → **Gerar novas credenciais**. Aparecem dois valores: o **emissor JWT** (`user:…`) e o **segredo JWT**.
3. Salve os dois num arquivo **fora do repositório**, que só você lê:

   ```bash
   mkdir -p ~/.config/leitor-voz && chmod 700 ~/.config/leitor-voz
   nano ~/.config/leitor-voz/amo.env      # cole as 2 linhas abaixo com os seus valores
   chmod 600 ~/.config/leitor-voz/amo.env
   ```

   ```ini
   WEB_EXT_API_KEY=user:12345678:123
   WEB_EXT_API_SECRET=cole-aqui-o-segredo
   ```

   > O segredo é como uma senha: não commite, não cole em chat. O script recusa o arquivo se ele não estiver com `chmod 600`, e nunca mostra os valores. Para usar outro caminho: `LEITOR_AMO_ENV=/caminho/amo.env ./assinar-firefox.sh`.

## Assinar uma versão

```bash
cd ~/estudos/gravador-de-telas/leitor-voz
npm install                  # só na primeira vez (instala o web-ext)
./assinar-firefox.sh --check # opcional: build + validação da Mozilla, sem enviar nada
./assinar-firefox.sh         # envia e baixa o .xpi assinado
```

O script faz, nesta ordem:

1. **Build** de `extensao/`.
2. **`web-ext lint`**, a validação oficial da Mozilla. Erros bloqueiam o envio. Os avisos de `eval`/`innerHTML` são das bibliotecas oficiais (Tesseract, pdf.js e Readability), e os de `sidePanel`/`service_worker` são das chaves do Chrome. Todos são esperados.
3. **Gera `dist/leitor-voz-fonte-<versão>.zip`**, com o código-fonte e o build, e envia junto para os revisores.
4. **Envia no canal `unlisted`** e espera a aprovação, até 15 minutos.
5. **Salva `dist/leitor-voz-<versão>.xpi`**.

## Instalar o .xpi

Firefox (140 ou mais novo) → `about:addons` → ⚙️ → **Instalar extensão de um arquivo…** → escolha o `.xpi`.

Depois, se o painel mostrar o aviso de acesso aos sites, clique em **Permitir**.

## Nova versão

O AMO **não aceita reenviar o mesmo número de versão**. A cada mudança:

```bash
# 1) aumente "version" em package.json (ex.: 1.0.0 → 1.0.1)
# 2) assine
./assinar-firefox.sh
# 3) instale o novo .xpi por cima do anterior (mesmo passo de instalação)
```

## Problemas comuns

| Mensagem | Causa | Solução |
|---|---|---|
| `credenciais não encontradas` | Arquivo ausente | Refaça o passo 3 das credenciais |
| `precisa de chmod 600` | Arquivo legível por outros | `chmod 600 ~/.config/leitor-voz/amo.env` |
| `401` / `Unauthorized` | Chave errada, expirada ou com espaços sobrando | Gere novas credenciais no AMO e substitua no arquivo |
| `Version … already exists` / `já foi assinada` | Número de versão repetido | Aumente `version` em `package.json` |
| `Duplicate add-on ID` | O ID `leitor-voz@soaresnetoh.github.io` já foi usado por outra conta | Troque o `id` em `build.mjs` (`browser_specific_settings.gecko.id`) |
| Ficou "em revisão" e não baixou | Revisão manual (raro no canal não listado) | Aguarde o e-mail do AMO e baixe o `.xpi` em https://addons.mozilla.org/developers/addons |
