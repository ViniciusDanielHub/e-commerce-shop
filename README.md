# ecommerce

Loja em microsserviços (TypeScript). Código novo, escrito do zero.

## Rodar
Precisa de Node 22+ (alvo: 24), pnpm e Docker.

    pnpm install
    pnpm env:sync   # cria ou completa o .env (o pnpm dev também faz isso)
    docker compose down -v   # só se já tinha rodado antes (apaga os dados e cria os bancos novos)
    docker compose up -d --wait
    pnpm dev

Painel: http://localhost:3001. Crie uma conta na loja, entre no painel com ela, copie o id mostrado
para `ADMIN_USER_IDS` no `.env` e reinicie o `pnpm dev`.

Loja: http://localhost:3000 (crie uma conta, adicione ao carrinho, finalize).
API: http://localhost:4000. O Kafka pode levar alguns segundos; se um serviço cair na partida, rode `pnpm dev` de novo.

## Testes
`pnpm test` precisa só de um PostgreSQL (o do compose serve). Os testes sobem um servidor Temporal próprio, baixado na primeira
execução (ou use o seu binário com `TEMPORAL_CLI_PATH`).

Sem Kafka, com PostgreSQL, Redis e Temporal no ar: `pnpm exec tsx scripts/all-in-one.ts` e, em outro terminal,
`./scripts/smoke.sh` (faz uma compra aprovada e uma recusada).

## Como funciona
    web, admin (Next.js, BFF) -> gateway -> identity | catalog | cart | order | payment | inventory | shipping | search
    order --gRPC--> catalog (preço)      order --HTTP--> shipping (frete)
    order.created -> payment guarda o token; order inicia o workflow checkout-<pedido>
      checkout: reserva estoque -> cobra -> (espera webhook) -> baixa estoque, pedido PAID
        sem estoque ou recusado -> libera a reserva, pedido CANCELLED
      order.paid / order.cancelled -> carrinho, envio, e-mail
    painel "Reembolsar" -> workflow refund-<pedido>: estorna -> repõe estoque (opcional) -> REFUNDED
      estorno recusado -> o pedido volta para PAID, marcado no painel
    product.updated -> search reindexa

Workflows em http://localhost:8233. Ao atualizar de uma versão sem Temporal, não deixe pedidos
PENDING: eles não têm workflow. Limpe o Kafka ou suba o banco do zero.

## Arquitetura
Cada serviço segue Clean Architecture em `services/<nome>/src` (só as camadas que ele precisa):

    domain/          entidades e regras puras, sem bibliotecas
    application/     casos de uso e portas (interfaces); depende só de domain
    infrastructure/  banco, filas e APIs externas; implementa as portas
    presentation/    controllers HTTP/gRPC e consumidores de eventos
    main.ts          monta as dependências

`tests/architecture.test.ts` falha se uma camada importar o que não deve. Os workflows do Temporal ficam em
`order/infrastructure/temporal`, porque dependem do SDK.

## Recomendação (pgvector)
`recommendation` mostra "Você também pode gostar" na página do produto: texto parecido (vetores no pgvector)
mais o que foi comprado junto. O vetor é calculado localmente, sem API externa; compara palavras, não significado.

## Analytics (ClickHouse)
A aba Analytics do painel mostra pedidos, receita, vendas por dia e mais vendidos dos últimos 30 dias.
Os eventos não levam e-mail, CEP nem dados de pagamento. Os testes exigem `CLICKHOUSE_TEST_URL=http://localhost:8123`.

**Se o banco já existia** antes destes serviços, crie o novo sem apagar nada:

    docker compose up -d --wait
    docker compose exec postgres createdb -U shop recommendation

## Kubernetes
`./scripts/k8s-local.sh` sobe tudo num cluster kind, com Gateway API (Envoy Gateway). Reserve uns 8 GB de RAM
para o Docker. O primeiro usuário vira admin colocando o id em `ADMIN_USER_IDS` (`infra/k8s/base/config.yaml`)
e rodando `kubectl apply -k infra/k8s/overlays/local` seguido de `kubectl -n shop rollout restart deployment gateway`.

## Feature flags
Regras em `infra/k8s/base/flags.json` (flagd + OpenFeature). Mudou no Git, o Argo CD aplica e o flagd recarrega
sem reiniciar (o kubelet pode levar cerca de um minuto para atualizar o arquivo no pod).

| flag | desligada |
|---|---|
| `checkout` | `POST /v1/orders` responde 503 e o carrinho avisa |
| `search` | a busca cai para o filtro por nome no catálogo |
| `recommendations` | a lista de relacionados some |

`GET /v1/features` devolve o estado atual (com token, vale a regra do usuário). Webhooks e rotas do painel nunca
dependem de flag. Liberar para parte dos usuários, por exemplo 10% sem recomendações:

    "recommendations": { "state": "ENABLED", "variants": { "on": true, "off": false }, "defaultVariant": "on",
      "targeting": { "fractional": [["off", 10], ["on", 90]] } }

Regra por usuário só vale em chamadas com login; recomendações e busca são públicas, então hoje só `checkout`
e `/v1/features` recebem o usuário. Para uma flag nova, inclua em `FLAGS` no gateway e no `flags.json`.

## Observabilidade
OpenTelemetry nos serviços -> Collector -> Tempo (traces), Prometheus (métricas) e Loki (logs), vistos no Grafana.
O Tempo também gera o mapa de serviços. Os alertas ficam em `infra/observability/alerts.yaml`; **não há
Alertmanager**, então eles aparecem no Prometheus mas não notificam ninguém.

    docker compose --profile observability up -d     # e OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 no .env

No Kubernetes, `kubectl apply -k infra/observability` usa os mesmos arquivos de configuração.

## Produção: Terraform, Cloudflare e Argo CD
    visitante -> Cloudflare (DNS, TLS, cache, limite) -> Tunnel -> cloudflared -> Envoy Gateway -> serviços
    git push -> Argo CD -> cluster

O cluster não precisa de IP público. Você precisa de: um cluster Kubernetes com StorageClass padrão, o domínio
no Cloudflare, o repositório no GitHub e bancos/Redis/Kafka/OpenSearch/ClickHouse/Temporal gerenciados.

1. Em `infra/k8s/overlays/production`: troque `example.com` (`hosts.yaml`, `config.yaml`), os endereços da
   infraestrutura e `SEU-USUARIO` (`kustomization.yaml`). Faça commit e push.
2. Publique a primeira versão: `git tag v1.0.0 && git push origin v1.0.0` (workflow `release`). Espere terminar.
   Se os pacotes do GHCR forem privados, torne-os públicos ou configure um `imagePullSecret`.
3. Cloudflare (token com Tunnel, DNS, Zone Settings, Cache Rules, WAF, R2 e Access: edição):

       cd infra/terraform/cloudflare && cp terraform.tfvars.example terraform.tfvars   # preencha
       export CLOUDFLARE_API_TOKEN=...
       terraform init && terraform apply

4. Cluster:

       export TF_VAR_tunnel_token="$(terraform output -raw tunnel_token)"
       cd ../cluster && cp terraform.tfvars.example terraform.tfvars                    # preencha
       terraform init && terraform apply

5. Segredos da aplicação, fora do Git e do estado do Terraform:

       kubectl -n shop create secret generic shop-secrets --from-env-file=secrets.env

Cuidados:
- O estado do Terraform guarda o token do túnel e a senha do Grafana: use um backend remoto com acesso restrito.
- TLS e rulesets valem para a zona inteira. Se ela já tem regras de cache ou de rate limit, importe antes.
- Depois de mudar o ConfigMap `shop-config`, rode `kubectl -n shop rollout restart deployment`.
- `CLIENT_IP_HEADER` só é seguro enquanto a única entrada for o túnel. As chamadas feitas pelo servidor do Next
  (páginas da loja) ainda contam no limite do gateway pelo IP do pod `web`.
- Painel: preencha `admin_emails` para colocá-lo atrás do Cloudflare Access.

Falta: NetworkPolicy, autoscaling e TLS interno.

## Frete
Com `MELHORENVIO_TOKEN`, `MELHORENVIO_CONTACT_EMAIL` e `SHIPPING_ORIGIN_CEP` a cotação é real (Melhor Envio:
Correios, Jadlog e outras). Comece no sandbox (`MELHORENVIO_ENV=sandbox`). Cadastre no painel o peso e as
medidas de cada variação já embalada; os valores padrão (300 g, 15×5×20 cm) são só um ponto de partida.
A compra da etiqueta continua manual.

## Imagens
No painel, escolha o arquivo no produto (JPEG, PNG ou WebP até 5 MB). Preencha no `.env` um destes:
`CLOUDINARY_URL` (ou as três variáveis); `R2_*`; ou `S3_BUCKET` + `S3_PUBLIC_URL` (CloudFront).
No R2 e no S3, a URL pública é a do CDN, e o bucket precisa estar acessível por ela.

## Pagamento
`PAYMENT_PROVIDER` no `.env`: `fake` (padrão), `stripe` ou `mercadopago`. Use chaves de **teste**.
- Stripe: `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY` e, para webhooks em desenvolvimento,
  `stripe listen --forward-to localhost:4000/v1/webhooks/stripe` (dá o `STRIPE_WEBHOOK_SECRET`).
- Mercado Pago: `MP_PUBLIC_KEY`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`. O webhook precisa de URL pública.
- Antifraude: limites `FRAUD_*` por usuário e valor, além do Radar (Stripe) e da análise do Mercado Pago.

Pix e boleto não estão implementados. As telas de cartão e as APIs reais ainda não foram testadas com chaves.

## Testado
- `pnpm test`: checkout e reembolso no Temporal, clique duplo, última unidade, webhook repetido, expiração, dead letters.
- Compra aprovada e recusada com todos os serviços no ar (HTTP, gRPC, PostgreSQL, Redis), com
  barramento em memória no lugar do Kafka. Painel: produto, estoque e envio pela API.

## O que ainda NÃO está pronto
- Kafka, OpenSearch, docker-compose, Stripe e Resend nunca foram executados.
- Terraform, Argo CD, Cloudflare, os manifests de observabilidade no cluster e o Grafana ainda não foram aplicados de verdade.
- Upload para Cloudinary, R2 e S3 e estorno no Stripe/Mercado Pago ainda não foram testados com chaves.
- Reembolso é só total. Imagem antiga não é apagada do armazenamento. Mensagens de erro da API são só em português.
- Antes de produção: TLS no gRPC, um usuário de banco por serviço, verificação de e-mail,   limite de requisições por IP real do cliente, migrações versionadas, notificação dos alertas. Cobrança que falha sempre continua travando a partição, de propósito.
- A indexação da busca lê só os primeiros 200 resultados do catálogo (falta paginação).
- A cotação do Melhor Envio não foi testada com token real; a compra de etiqueta não está integrada.
- Excluir produto é exclusão lógica: os pedidos antigos continuam íntegros.

## Falta
Sentry, Alertmanager, OpenAPI, PgBouncer,
app Expo,
Playwright, Testcontainers, Pact, k6.
