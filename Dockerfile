FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --offline

FROM node:24-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production PATH="/opt/venv/bin:$PATH"
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv libreoffice-writer fonts-noto-core fonts-dejavu-core tesseract-ocr-ara tesseract-ocr-eng tesseract-ocr curl ca-certificates util-linux bubblewrap && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi; python3 -m venv /opt/venv && pip install --no-cache-dir -r requirements.txt
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.font-cache && chown node:node /app/.font-cache
USER node
CMD ["node","server.mjs"]
