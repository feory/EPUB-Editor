#!/bin/sh
set -e

# Fix data/temp/db dir permissions for volume mounts (entrypoint runs as root)
chown -R appuser:appuser /app/data /app/temp /app/db 2>/dev/null || true

# Há livros mas não há base de dados = o ebooks.db não foi movido para ./db. Arrancar criava uma vazia.
if [ -n "$EPUB_DB" ] && [ ! -s "$EPUB_DB" ] && [ -n "$(ls -A /app/data 2>/dev/null)" ]; then
    echo "ERRO: $EPUB_DB não existe mas data/ tem livros. No servidor, com o backend parado: mkdir -p db && mv ebooks.db* db/" >&2
    exit 1
fi

# Drop to appuser
exec gosu appuser "$@"
