# ecommerce

Loja em microsserviços (TypeScript). Código novo, escrito do zero.

## Rodar
Precisa de Node 22+ (alvo: 24), pnpm e Docker.

    pnpm install
    cp .env.example .env
    docker compose down -v   # só se já tinha rodado antes (apaga os dados e cria os bancos novos)
    docker compose up -d --wait
    pnpm dev

Painel: http://localhost:3001. Crie uma conta na loja, entre no painel com ela, copie o id mostrado
para `ADMIN_USER_IDS` no `.env` e reinicie o `pnpm dev`.

Loja: http://localhost:3000 (crie uma conta, adicione ao carrinho, finalize).
API: http://localhost:4000. O Kafka pode levar alguns segundos; se um serviço cair na partida, rode `pnpm dev` de novo.

## Testes
`pnpm test` precisa só de um PostgreSQL (o do compose serve).

Sem Kafka, com PostgreSQL e Redis no ar: `pnpm exec tsx scripts/all-in-one.ts` e, em outro terminal,
`./scripts/smoke.sh` (faz uma compra aprovada e uma recusada).

## Como funciona
    web, admin (Next.js, BFF) -> gateway -> identity | catalog | cart | order | payment | inventory | shipping | search
    order --gRPC--> catalog (preço)      order --HTTP--> shipping (frete)
    order.created -> inventory reserva -> stock.reserved -> payment cobra
      payment.succeeded -> pedido PAID -> estoque baixado, carrinho limpo, envio liberado, e-mail
      payment.failed    -> pedido CANCELLED -> estoque liberado, e-mail
      stock.rejected    -> pedido CANCELLED
    pedido parado por 15 min -> order.expire_requested -> payment decide (cancela ou mantém)
    product.updated -> search reindexa

## Testado
- `pnpm test`: saga, clique duplo, última unidade, webhook repetido, expiração, dead letters.
- Compra aprovada e recusada com todos os serviços no ar (HTTP, gRPC, PostgreSQL, Redis), com
  barramento em memória no lugar do Kafka. Painel: produto, estoque e envio pela API.

## O que ainda NÃO está pronto
- Kafka, OpenSearch, docker-compose, Stripe e Resend nunca foram executados.
- A loja não tem Stripe Elements: usa tokens de teste.
- Antes de produção: TLS no gRPC, um usuário de banco por serviço, verificação de e-mail, antifraude,
  limite de requisições por IP real do cliente, migrações versionadas, métricas e alertas
  (`dead_letters` é consultada à mão). Cobrança que falha sempre continua travando a partição, de propósito.
- A indexação da busca lê só os primeiros 200 resultados do catálogo (falta paginação).
- Frete é uma tabela fictícia. O painel não edita nem remove produtos (a API já permite editar).

## Falta
Temporal, OpenTelemetry/Grafana/Sentry, OpenAPI, shadcn/ui, next-intl, nuqs, Zustand, PgBouncer, S3/R2,
recomendação (pgvector), analytics (ClickHouse), app Expo, Kubernetes, Terraform, Argo CD, feature flags,
Playwright, Testcontainers, Pact, k6.
