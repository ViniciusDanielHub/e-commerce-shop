# ecommerce

Loja em microsserviços (TypeScript). Código novo, escrito do zero.

## Rodar
Precisa de Node 22+ (alvo: 24), pnpm e Docker.

    pnpm install
    docker compose up -d --wait
    pnpm dev

Loja: http://localhost:3000 (crie uma conta, adicione ao carrinho, finalize).
API: http://localhost:4000. O Kafka pode levar alguns segundos; se um serviço cair na partida, rode `pnpm dev` de novo.

## Testes
Precisam só de um PostgreSQL (o do compose serve): `pnpm test`.

## Como funciona
    web (Next.js, BFF) -> gateway -> identity | catalog | cart | order | payment
    order --gRPC--> catalog (preço)
    order.created -> inventory reserva -> stock.reserved -> payment cobra
      payment.succeeded -> pedido PAID, estoque baixado, carrinho limpo
      payment.failed    -> pedido CANCELLED, estoque liberado
      stock.rejected    -> pedido CANCELLED

| Garantia | Onde | Testado |
|---|---|---|
| Saga com compensação | services/inventory/src/domain.ts | sim |
| Outbox e inbox | packages/platform | sim, com barramento em memória |
| Idempotência (pedido, cobrança, webhook) | order e payment | sim |
| Estoque atômico | UPDATE condicional no inventory | sim |
| Dinheiro em centavos | colunas inteiras | sim |

## O que ainda NÃO está pronto
- O adaptador Kafka, o carrinho com Redis em fluxo completo, o gRPC e o docker-compose não foram executados em conjunto.
- O provedor Stripe não foi testado contra o Stripe. A loja não tem Stripe Elements: usa tokens de teste.
- Não use em produção ainda:
  - pedido sem resposta fica PENDING com estoque preso (falta expiração, via Temporal);
  - mensagem que sempre falha é repetida sem fim (falta fila de mensagens mortas);
  - gRPC sem TLS; um único usuário de banco em desenvolvimento;
  - o limite de requisições vê o IP do servidor web, não o do cliente;
  - não há antifraude nem verificação de e-mail.
- Migrações são SQL na partida (CREATE IF NOT EXISTS), sem versionamento.

## Próximas etapas
1. Frete, notificações, busca (OpenSearch), painel admin.
2. Temporal, OpenTelemetry, OpenAPI, shadcn/ui, next-intl, nuqs, Zustand, PgBouncer.
3. Recomendação (pgvector), analytics (ClickHouse), app Expo, Kubernetes, Terraform, Argo CD, Playwright, Pact, k6.
# e-commerce-shop
