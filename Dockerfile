FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

COPY . .
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace @aurora/server --include-workspace-root

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 AURORA_WEB_ROOT=/app/web

COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/server/dist ./server
COPY --from=build /app/web/dist ./web

# numeric so kubelet can verify runAsNonRoot without resolving /etc/passwd
USER 1000:1000
EXPOSE 8080
CMD ["node", "server/main.js"]
