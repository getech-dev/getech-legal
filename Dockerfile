FROM node:22-alpine

WORKDIR /app

ENV HOSTNAME=0.0.0.0 \
    PORT=3000

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/research/package.json packages/research/package.json

RUN npm ci --include=dev

COPY . .

RUN npm run build

RUN mkdir -p apps/web/.next/standalone/apps/web/.next \
    && cp -R apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static \
    && if [ -d apps/web/public ]; then cp -R apps/web/public apps/web/.next/standalone/apps/web/public; fi

ENV NODE_ENV=production

EXPOSE 3000

CMD ["node", "apps/web/.next/standalone/apps/web/server.js"]
