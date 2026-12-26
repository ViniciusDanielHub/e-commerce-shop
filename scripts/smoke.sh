#!/usr/bin/env bash
# Compra de ponta a ponta contra os serviços no ar (gateway em :4000).
set -euo pipefail
API=${API:-http://localhost:4000}
EMAIL="teste$RANDOM$RANDOM@exemplo.com"
TOKEN=$(curl -fsS -D - -o /dev/null -X POST $API/api/auth/sign-up/email -H 'content-type: application/json' -H 'origin: http://localhost:3000' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"senha-segura-123\",\"name\":\"t\"}" | tr -d '\r' | awk 'tolower($1)=="set-auth-token:"{print $2}')
buy() {
  local id
  id=$(curl -fsS -X POST $API/v1/orders -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' -H "idempotency-key: smoke-$RANDOM$RANDOM" \
    -d "{\"items\":[{\"variantId\":\"00000000-0000-4000-8000-000000000003\",\"quantity\":1}],\"paymentToken\":\"$1\",\"cep\":\"01001000\",\"shippingOption\":\"padrao\",\"shippingCents\":1500}" | sed -E 's/.*"id":"([^"]+)".*/\1/')
  for _ in $(seq 20); do
    out=$(curl -fsS $API/v1/orders/$id -H "authorization: Bearer $TOKEN")
    [[ $out != *PENDING* ]] && break
    sleep 1
  done
  echo "$out"
}
buy aprovar | grep '"status":"PAID"'
buy recusar | grep '"status":"CANCELLED"'
echo "OK"
