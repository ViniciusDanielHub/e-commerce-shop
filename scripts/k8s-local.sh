#!/usr/bin/env bash
# Sobe a loja num cluster local (kind). Precisa de: Docker aberto, kind, kubectl e helm.
set -euo pipefail
cd "$(dirname "$0")/.."
CLUSTER=shop

kind get clusters | grep -qx $CLUSTER || kind create cluster --name $CLUSTER
CTX="--context kind-$CLUSTER" # nunca aplica em outro cluster por engano

for s in gateway identity catalog cart order inventory payment shipping notification search recommendation analytics; do
  docker build -q -f infra/Dockerfile --build-arg SERVICE=$s -t shop/$s:dev .
done
docker build -q -t shop/pgbouncer:dev infra/pgbouncer
for a in web admin; do docker build -q -f infra/Dockerfile.next --build-arg APP=$a -t shop/$a:dev .; done
for n in gateway identity catalog cart order inventory payment shipping notification search recommendation analytics web admin pgbouncer; do
  kind load docker-image shop/$n:dev --name $CLUSTER
done

helm upgrade --install eg oci://docker.io/envoyproxy/gateway-helm --version v1.9.1 \
  -n envoy-gateway-system --create-namespace --kube-context kind-$CLUSTER --wait
kubectl $CTX apply -f infra/k8s/platform/gatewayclass.yaml
kubectl $CTX apply -k infra/k8s/overlays/local
# observabilidade (mesmas configs do docker compose); a senha do Grafana é local e fixa
kubectl $CTX create namespace observability --dry-run=client -o yaml | kubectl $CTX apply -f -
kubectl $CTX -n observability create secret generic grafana-admin --from-literal=password=admin-local \
  --dry-run=client -o yaml | kubectl $CTX apply -f -
kubectl $CTX apply -k infra/observability
kubectl $CTX -n observability wait --for=condition=Available deployment --all --timeout=600s
kubectl $CTX -n shop wait --for=condition=Available deployment --all --timeout=600s

SVC=$(kubectl $CTX -n envoy-gateway-system get svc -l gateway.envoyproxy.io/owning-gateway-name=shop -o name)
echo "Loja:   http://loja.localhost:8080"
echo "Painel: http://painel.localhost:8080"
echo "API:    http://api.localhost:8080/v1/products   (Ctrl+C encerra o acesso)"
echo "Grafana (outro terminal): kubectl $CTX -n observability port-forward svc/grafana 3002:3000   (admin / admin-local)"
kubectl $CTX -n envoy-gateway-system port-forward "$SVC" 8080:80
