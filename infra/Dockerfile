# docker build -f infra/Dockerfile --build-arg SERVICE=order .
FROM node:24-slim
WORKDIR /app
RUN corepack enable
# certificados para o worker do Temporal (TLS)
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
ARG SERVICE
ENV SERVICE=$SERVICE
USER node
CMD ["sh", "-c", "cd services/$SERVICE && exec ../../node_modules/.bin/tsx --import ../../packages/platform/src/telemetry.ts src/main.ts"]
