# Java só para o EPUBCheck (tools/epubcheck): runtime mínimo com jlink (~60MB) em vez do
# default-jre-headless (~200MB). Módulos = `jdeps --print-module-deps` do epubcheck.jar + lib/
# (+ jdk.charsets: leitura de EPUBs noutras codificações). Ao atualizar o EPUBCheck, repetir o jdeps.
FROM eclipse-temurin:21-jdk AS jre
RUN jlink --add-modules java.base,java.compiler,java.desktop,java.security.jgss,java.sql,java.xml,jdk.unsupported,jdk.xml.dom,jdk.charsets \
    --strip-debug --no-man-pages --no-header-files --compress=zip-6 --output /opt/jre

FROM oven/bun:1.4-slim

ENV DEBIAN_FRONTEND=noninteractive \
    ELECTRON_DISABLE_SANDBOX=1 \
    ELECTRON_NO_SANDBOX=1 \
    ELECTRON_DISABLE_GPU=1 \
    LIBGL_ALWAYS_SOFTWARE=1 \
    NO_AT_BRIDGE=1

# Install system dependencies + Node.js 24 (LTS) via NodeSource (installs to /usr/lib)
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    gosu \
    ghostscript \
    imagemagick \
    ca-certificates \
    gnupg \
    rclone \
    libnss3 \
    libatk-bridge2.0-0 \
    libgtk-3-0 \
    libgbm1 \
    libasound2 \
    libxss1 \
    libxtst6 \
    fonts-liberation \
    xvfb \
    xauth \
    dbus-x11 \
    && curl -fsSL https://deb.nodesource.com/setup_24.x | bash - \
    && apt-get install -y nodejs \
    # gnupg só serviu ao setup do NodeSource (o curl fica: healthcheck do docker-compose)
    && apt-get purge -y --auto-remove gnupg \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Install @daisy/ace globally
# Versão fixa: cada build dá o mesmo Ace. Subir à mão e validar um EPUB depois.
RUN npm install -g @daisy/ace@1.4.6 \
    && npm cache clean --force \
    # `ace` usa o runner Electron (node_modules/electron): o Chrome que o puppeteer descarrega (~636MB) e o
    # zip de instalação do Electron (~113MB) em /root/.cache nunca são usados. Na MESMA layer, senão não poupa.
    && rm -rf /root/.cache \
    # Nada compila nem instala pacotes Node em runtime: headers (~54MB), npm e corepack fora;
    # a licença do Chromium (~19MB) não é usada pelo ace.
    && rm -rf /usr/include/node /usr/lib/node_modules/npm /usr/lib/node_modules/corepack \
        /usr/bin/npm /usr/bin/npx /usr/bin/corepack \
        /usr/lib/node_modules/@daisy/ace/node_modules/electron/dist/LICENSES.chromium.html \
    # Remove all Electron locales except en-US (~150MB savings)
    && find /usr/lib/node_modules/@daisy/ace/node_modules/electron/dist/locales \
       -name "*.pak" ! -name "en-US.pak" -delete 2>/dev/null || true

# Fix chrome-sandbox permissions (SUID needed for non-root Electron)
RUN chmod 4755 /usr/lib/node_modules/@daisy/ace/node_modules/electron/dist/chrome-sandbox 2>/dev/null \
    || echo "chrome-sandbox chmod skipped"

# Wrap ace to always use xvfb-run (ensures DISPLAY is available regardless of how it's called)
RUN ACE_BIN=$(which ace) \
    && mv "$ACE_BIN" "${ACE_BIN}.real" \
    && printf '#!/bin/sh\nexport NO_AT_BRIDGE=1\nexec xvfb-run -a "%s.real" "$@"\n' "$ACE_BIN" > "$ACE_BIN" \
    && chmod +x "$ACE_BIN"

# Verify ace works headlessly
RUN ace --version && echo "✓ ace ready"

COPY --from=jre /opt/jre /opt/jre
ENV JAVA_HOME=/opt/jre \
    PATH="/opt/jre/bin:${PATH}"

# Create non-root user BEFORE copying files so COPY --chown doesn't duplicate /app in a new layer
RUN useradd -m -u 1001 appuser

WORKDIR /app

# Install production dependencies.
# O backend importa apenas `jose` e `sharp` (o resto das deps é do frontend, que se compila
# na imagem nginx): o package.json fica só com esses dois antes de instalar, nas versões do bun.lock
# (sem --production, que congela o lockfile e falharia com o package.json reduzido). Ver os imports de server/*.js antes de acrescentar algo à lista.
COPY package.json bun.lock ./
RUN bun -e "const f='package.json',p=JSON.parse(await Bun.file(f).text()),keep=['jose','sharp']; \
      p.dependencies=Object.fromEntries(keep.map(k=>[k,p.dependencies[k]])); delete p.devDependencies; \
      await Bun.write(f,JSON.stringify(p,null,2))" \
    && bun install \
    && rm -rf /root/.bun/install/cache

COPY --chown=appuser:appuser server.js ./
COPY --chown=appuser:appuser server/ ./server/
COPY --chown=appuser:appuser shared/ ./shared/
COPY --chown=appuser:appuser tools/ ./tools/
RUN mkdir -p data temp db && chown appuser:appuser /app data temp db

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3999

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["bun", "server.js"]
