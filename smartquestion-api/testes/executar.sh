#!/usr/bin/env bash
# Uso: testes/executar.sh [pasta "telegram" do GS SIS]. Sem a pasta, pula o teste de entrega.
set -euo pipefail
cd "$(dirname "$0")/.."; T=$(mktemp -d); export SQ_TESTE_LOCAL=1 SQ_PRIVATE_DIR=$T/priv SQ_FALSO_LOG=$T/log SQ_FALSO_MODO=$T/modo GSSIS_BOT_PRIVATE_DIR=$T/gssis
trap 'kill $(jobs -p) 2>/dev/null; rm -rf "$T"' EXIT
mkdir -p "$T/gssis"; : > "$T/log"; : > "$T/modo"
php -S 127.0.0.1:8901 testes/soap-falso.php 2>/dev/null & php -d variables_order=EGPCS -S 127.0.0.1:8902 -t . 2>/dev/null &
[ -n "${1:-}" ] && { php -S 127.0.0.1:8903 -t "$1" 2>"$T/gssis.log" & }
sleep 1
php testes/testes.php "${1:-}"
