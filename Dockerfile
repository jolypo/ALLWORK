FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; npm ci --no-audit --no-fund || { echo '[V11.9] [خطأ] تعذر تثبيت حزم Node، راجع package-lock.json والاتصال' >&2; exit 1; }
COPY . .
RUN npm run build && npm prune --omit=dev --offline || { echo '[V11.9] [خطأ] تعذر بناء Next.js أو تنظيف الحزم، راجع أول خطأ أعلاه' >&2; exit 1; }

FROM node:24-bookworm-slim
ENV NEXT_TELEMETRY_DISABLED=1 NODE_ENV=production PATH="/opt/venv/bin:$PATH"
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv libreoffice-writer fonts-noto-core fonts-dejavu-core tesseract-ocr-ara tesseract-ocr-eng tesseract-ocr curl ca-certificates util-linux bubblewrap && rm -rf /var/lib/apt/lists/* || { echo '[V11.9] [خطأ] تعذر تثبيت LibreOffice وOCR وحزم النظام، راجع مستودعات Debian' >&2; exit 1; }
COPY requirements.txt .
RUN --mount=type=secret,id=ca if [ -f /run/secrets/ca ]; then export PIP_CERT=/run/secrets/ca; fi; python3 -m venv /opt/venv && pip install --no-cache-dir -r requirements.txt || { echo '[V11.9] [خطأ] تعذر تثبيت محرك Python، راجع requirements.txt' >&2; exit 1; }
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/.font-cache && chown node:node /app/.font-cache || { echo '[V11.9] [خطأ] تعذر إعداد مجلد الخطوط، تحقق من الصلاحيات' >&2; exit 1; }
USER node
CMD ["node","server.mjs"]
