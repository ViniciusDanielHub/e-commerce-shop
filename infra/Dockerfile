# docker build -f infra/Dockerfile --build-arg SERVICE=order .
FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
ENV NODE_ENV=production
ARG SERVICE
ENV SERVICE=$SERVICE
USER node
CMD ["sh", "-c", "cd services/$SERVICE && exec ../../node_modules/.bin/tsx src/main.ts"]
