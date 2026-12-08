# API image, which also processes uploaded scans. Build from this folder: docker build -t marms-api .
# Node 24 (the current Active LTS line) on Debian 13. Includes Tesseract (English plus the packs in TESSERACT_LANGS)
# for OCR and Poppler (pdftoppm) for PDF thumbnails and scanned-PDF OCR.
FROM node:24-trixie-slim
ARG TESSERACT_LANGS="eng"
RUN apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends tesseract-ocr $(for l in $TESSERACT_LANGS; do echo tesseract-ocr-$l; done) poppler-utils ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
# The npm and corepack tools are removed after installing dependencies: the running service never needs them,
# and they carry their own vulnerable dependencies.
RUN npm ci --omit=dev && npm cache clean --force \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY src ./src
COPY scripts ./scripts
RUN mkdir -p uploads/tmp logs storage && chown -R node:node /app
USER node
EXPOSE 4301
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:4301/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
