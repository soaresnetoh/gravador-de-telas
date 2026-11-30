#!/usr/bin/env bash
# Roda o Gravador de telas no seu computador e abre em http://localhost:8080
#
#   ./rodar.sh            sobe (com Docker; sem Docker, usa o Python)
#   ./rodar.sh parar      para o container
#   PORTA=9000 ./rodar.sh usa outra porta
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
PORTA="${PORTA:-8080}"
URL="http://localhost:$PORTA"

if [[ "${1:-}" == parar ]]; then
  docker compose down
  exit 0
fi

abrir() {
  if command -v xdg-open >/dev/null; then xdg-open "$URL" >/dev/null 2>&1 || true
  elif [[ "$(uname)" == Darwin ]]; then open "$URL" || true
  fi
}

if command -v docker >/dev/null && docker compose version >/dev/null 2>&1; then
  PORTA="$PORTA" docker compose up -d --build
  echo "✅ Gravador de telas rodando em $URL  (para parar: ./rodar.sh parar)"
  abrir
elif command -v python3 >/dev/null; then
  echo "Docker não encontrado — usando o servidor do Python. Ctrl+C para parar."
  echo "✅ Abra $URL"
  abrir
  exec python3 -m http.server "$PORTA" --bind 127.0.0.1
else
  echo "❌ Precisa de Docker (com o compose) ou de Python 3 instalado." >&2
  exit 2
fi
