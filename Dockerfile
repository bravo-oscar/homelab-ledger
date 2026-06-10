FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY packages/shared/package*.json packages/shared/
COPY packages/api/package*.json packages/api/
COPY packages/web/package*.json packages/web/
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4010 \
    HOMELAB_LEDGER_DB=/data/homelab-ledger.sqlite
COPY package*.json ./
COPY packages/shared/package*.json packages/shared/
COPY packages/api/package*.json packages/api/
COPY packages/web/package*.json packages/web/
RUN npm ci --omit=dev --workspace @homelab-ledger/api --workspace @homelab-ledger/shared && npm cache clean --force
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/api/dist packages/api/dist
COPY --from=build /app/packages/web/dist packages/web/dist
VOLUME ["/data"]
EXPOSE 4010
CMD ["npm", "--workspace", "@homelab-ledger/api", "run", "start"]
