#!/usr/bin/env bash
# Assina a extensão no addons.mozilla.org (canal "não listado") e gera o .xpi instalável no Firefox.
# Passo a passo completo: ASSINAR-FIREFOX.md
#
#   ./assinar-firefox.sh            build → lint → envia para assinatura → baixa o .xpi em dist/
#   ./assinar-firefox.sh --check    só build + lint (não envia nada)
#
# Credenciais: arquivo fora do repositório (padrão ~/.config/leitor-voz/amo.env, chmod 600) com
#   WEB_EXT_API_KEY=user:12345:67
#   WEB_EXT_API_SECRET=...
# O script nunca mostra os valores.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

CRED="${LEITOR_AMO_ENV:-$HOME/.config/leitor-voz/amo.env}"
VERSAO="$(node -p "require('./package.json').version")"
XPI="dist/leitor-voz-$VERSAO.xpi"
FONTE="dist/leitor-voz-fonte-$VERSAO.zip"

ok()   { printf '✅ %s\n' "$*"; }
info() { printf 'ℹ️  %s\n' "$*"; }
fail() { printf '❌ %s\n   Ajuda: %s/ASSINAR-FIREFOX.md\n' "$*" "$PWD" >&2; exit 1; }

[[ -x node_modules/.bin/web-ext ]] || fail "web-ext não instalado: rode 'npm install' nesta pasta"

# 1) build + lint (erros bloqueiam; avisos das bibliotecas são esperados)
node build.mjs --no-zip >/dev/null
ok "build da versão $VERSAO em extensao/"
lint_json="$(mktemp)"; trap 'rm -f "$lint_json"' EXIT
node_modules/.bin/web-ext lint --source-dir extensao --output json --self-hosted=false >"$lint_json" 2>/dev/null || true
erros="$(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(j.summary.errors);for(const e of j.errors)console.error("   - "+e.code+" "+(e.file||"")+": "+e.message)' "$lint_json")"
[[ "$erros" == 0 ]] || fail "web-ext lint encontrou $erros erro(s)"
ok "web-ext lint sem erros"
[[ "${1:-}" == --check ]] && { info "modo --check: nada foi enviado"; exit 0; }

# 2) não reenvia uma versão já assinada (o AMO recusa número de versão repetido)
[[ -f "$XPI" ]] && fail "a versão $VERSAO já foi assinada ($XPI). Aumente \"version\" em package.json e rode de novo"

# 3) credenciais
[[ -f "$CRED" ]] || fail "credenciais não encontradas em $CRED"
perm="$(stat -c '%a' "$CRED")"
[[ "$perm" == 600 || "$perm" == 400 ]] || fail "$CRED precisa de chmod 600 (está $perm)"
set -a; # shellcheck disable=SC1090
source "$CRED"; set +a
[[ -n "${WEB_EXT_API_KEY:-}" && -n "${WEB_EXT_API_SECRET:-}" ]] || fail "faltam WEB_EXT_API_KEY e/ou WEB_EXT_API_SECRET em $CRED"
ok "credenciais carregadas de $CRED"

# 4) código-fonte para os revisores (o que gera extensao/ a partir de src/ + bibliotecas do npm)
mkdir -p dist
rm -f "$FONTE"
zip -qr "$FONTE" src build.mjs package.json package-lock.json README.md ASSINAR-FIREFOX.md
ok "código-fonte para revisão: $FONTE"

# 5) assinatura (canal unlisted: só quem tem o arquivo instala; aprovação automática em minutos)
info "enviando a versão $VERSAO ao addons.mozilla.org (pode levar alguns minutos)…"
saida="$(mktemp -d)"
node_modules/.bin/web-ext sign \
  --source-dir extensao \
  --channel unlisted \
  --artifacts-dir "$saida" \
  --upload-source-code "$FONTE" \
  --approval-timeout 900000
assinado="$(find "$saida" -name '*.xpi' -print -quit)"
[[ -n "$assinado" ]] || fail "o AMO não devolveu o .xpi (veja a mensagem acima; a versão pode estar em revisão)"
mv "$assinado" "$XPI"
rm -rf "$saida"
ok "assinado: $PWD/$XPI"
info "Instale: Firefox → about:addons → ⚙️ → Instalar extensão de um arquivo… → $XPI"
