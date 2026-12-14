#!/usr/bin/env bash
set -eu
# EPUB de teste vem de Epub/Testes (fora do git)
cp "$(dirname "$0")/../../../../../Epub/Testes/9789724429670.epub" .
cat > aprovados.json <<'JSON'
{
  "image/capa.jpg": { "alt": "Capa de Escritos Políticos, de Nicolau Maquiavel" },
  "image/Rostos_—_Escritos_Politicos_—_PRINT.png": { "alt": "", "decorative": true },
  "image/Rostos_—_Escritos_Politicos_—_PRINT1.png": { "alt": "Rosto: Escritos Políticos" },
  "image/Rostos_—_Escritos_Politicos_—_PRINT2.png": { "alt": "Rosto: Escritos Políticos, Nicolau Maquiavel" }
}
JSON
