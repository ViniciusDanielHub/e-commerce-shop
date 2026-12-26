// k6: vitrine e checkout contra o gateway.
//   k6 run tests/load/loja.js                  # fumaça (CI)
//   k6 run -e PROFILE=load tests/load/loja.js  # carga
// O gateway limita por IP: suba-o com RATE_LIMIT_MAX, AUTH_RATE_LIMIT_MAX e QUOTE_RATE_LIMIT_MAX altos.
// Use só em ambiente de teste (PAYMENT_PROVIDER=fake): cria contas e pedidos de verdade.
import http from "k6/http";
import { check, fail, sleep } from "k6";
import { Trend } from "k6/metrics";

const API = __ENV.API || "http://localhost:4000";
const load = __ENV.PROFILE === "load";
const VARIANT = "00000000-0000-4000-8000-000000000003";
const checkoutTime = new Trend("checkout_ate_final", true);

export const options = {
  scenarios: {
    vitrine: load
      ? { executor: "ramping-vus", exec: "browse", stages: [{ duration: "30s", target: 30 }, { duration: "2m", target: 30 }, { duration: "30s", target: 0 }] }
      : { executor: "constant-vus", exec: "browse", vus: 2, duration: "20s" },
    checkout: load
      ? { executor: "constant-arrival-rate", exec: "checkout", rate: 5, timeUnit: "1s", duration: "3m", preAllocatedVUs: 20, maxVUs: 50 }
      : { executor: "shared-iterations", exec: "checkout", vus: 2, iterations: 6, maxDuration: "1m" },
  },
  thresholds: {
    checks: ["rate>0.99"],
    http_req_failed: ["rate<0.01"],
    "http_req_duration{scenario:vitrine}": ["p(95)<500"],
    checkout_ate_final: ["p(95)<10000"],
    // iterações que o k6 não conseguiu iniciar também são falha de capacidade
    dropped_iterations: ["count<10"],
  },
};

const json = (token, extra = {}) => ({
  headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
});

export function setup() {
  const run = Date.now();
  // um usuário por VU de checkout, para os carrinhos não se misturarem
  return Array.from({ length: load ? 50 : 2 }, (_, i) => {
    const res = http.post(`${API}/api/auth/sign-up/email`, JSON.stringify({ email: `k6-${run}-${i}@exemplo.com`, password: "senha-segura-123", name: "k6" }), json());
    const token = res.headers["Set-Auth-Token"];
    if (!token) fail(`cadastro falhou: ${res.status} ${res.body}`);
    return token;
  });
}

export function browse() {
  const list = http.get(`${API}/v1/products`, { tags: { name: "produtos" } });
  if (check(list, { "lista produtos": (r) => r.status === 200 && r.json().length > 0 })) {
    const product = list.json()[0];
    check(http.get(`${API}/v1/products/${product.slug}`, { tags: { name: "produto" } }), { "abre produto": (r) => r.status === 200 });
  }
  sleep(1);
}

export function checkout(tokens) {
  const token = tokens[(__VU - 1) % tokens.length];
  const items = [{ variantId: VARIANT, quantity: 1 }];
  check(http.put(`${API}/v1/cart/items`, JSON.stringify(items[0]), json(token)), { "adiciona ao carrinho": (r) => r.status === 200 });

  const quote = http.post(`${API}/v1/shipping/quote`, JSON.stringify({ cep: "01001000", items }), json(token));
  if (!check(quote, { "cota o frete": (r) => r.status === 200 })) return;
  const option = quote.json().options[0];

  const started = Date.now();
  const order = http.post(`${API}/v1/orders`,
    JSON.stringify({ items, cep: "01001000", shippingOption: option.id, shippingCents: option.priceCents, paymentToken: "aprovar" }),
    json(token, { "idempotency-key": `k6-${started}-${__VU}-${__ITER}` }));
  if (!check(order, { "cria o pedido": (r) => r.status === 201 || r.status === 200 })) return;

  const id = order.json().id;
  let status = "PENDING";
  for (let i = 0; i < 50 && status === "PENDING"; i++) {
    sleep(0.2);
    const res = http.get(`${API}/v1/orders/${id}`, { ...json(token), tags: { name: "pedido" } });
    if (res.status === 200) status = res.json().status;
  }
  checkoutTime.add(Date.now() - started);
  // CANCELLED é esperado quando o estoque acaba ou o antifraude barra; PENDING parado é erro
  check(status, { "pedido chega ao fim": (s) => s === "PAID" || s === "CANCELLED" });
}
