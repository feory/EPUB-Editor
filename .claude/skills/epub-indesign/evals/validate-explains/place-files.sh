#!/usr/bin/env bash
set -eu
# EPUB de teste vem de Epub/Testes (fora do git)
cp "$(dirname "$0")/../../../../../Epub/Testes/9789724429670.epub" .
# ligação partida de propósito
mkdir -p OEBPS && unzip -p 9789724429670.epub OEBPS/Escritos_politicos_ebook-1.xhtml > OEBPS/Escritos_politicos_ebook-1.xhtml
perl -0pi -e 's{</body>}{<p><a href="Escritos_politicos_ebook-2.xhtml#nao_existe">ver adiante</a></p></body>}' OEBPS/Escritos_politicos_ebook-1.xhtml
zip -q 9789724429670.epub OEBPS/Escritos_politicos_ebook-1.xhtml && rm -r OEBPS
