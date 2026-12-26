# docker build -t shop/pgbouncer:dev infra/pgbouncer
# Imagem própria: pacote oficial do Debian, sem depender de imagem de terceiros.
FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends pgbouncer ca-certificates && rm -rf /var/lib/apt/lists/*
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
USER 1000:1000
EXPOSE 6432
ENTRYPOINT ["sh", "/usr/local/bin/entrypoint.sh"]
