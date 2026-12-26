# Prepara um cluster Kubernetes que já existe: Envoy Gateway, Argo CD e os segredos da infraestrutura.
# Daí em diante quem aplica a loja é o Argo CD, a partir do Git.
terraform {
  required_version = ">= 1.6"
  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.3"
    }
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 3.6"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}

provider "kubernetes" {
  config_path    = var.kubeconfig
  config_context = var.kube_context
}

provider "helm" {
  kubernetes = {
    config_path    = var.kubeconfig
    config_context = var.kube_context
  }
}

resource "kubernetes_namespace_v1" "ns" {
  for_each = toset(["argocd", "shop", "observability", "cloudflared", "external-secrets", "openbao"])

  metadata {
    name = each.key
  }

  lifecycle {
    # o Argo CD também anota o que aplica
    ignore_changes = [metadata[0].annotations, metadata[0].labels]
  }
}

resource "random_password" "grafana" {
  length  = 32
  special = false
}

resource "kubernetes_secret_v1" "grafana_admin" {
  metadata {
    name      = "grafana-admin"
    namespace = kubernetes_namespace_v1.ns["observability"].metadata[0].name
  }
  data = {
    password = random_password.grafana.result
  }
}

resource "kubernetes_secret_v1" "cloudflared_token" {
  metadata {
    name      = "cloudflared-token"
    namespace = kubernetes_namespace_v1.ns["cloudflared"].metadata[0].name
  }
  data = {
    token = var.tunnel_token
  }
}

# inclui os CRDs do Gateway API
resource "helm_release" "envoy_gateway" {
  name             = "eg"
  repository       = "oci://docker.io/envoyproxy"
  chart            = "gateway-helm"
  version          = var.envoy_gateway_version
  namespace        = "envoy-gateway-system"
  create_namespace = true
}

resource "helm_release" "argocd" {
  name       = "argocd"
  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argo-cd"
  version    = var.argocd_chart_version
  namespace  = kubernetes_namespace_v1.ns["argocd"].metadata[0].name
}

# lê o cofre e cria os Secrets; precisa existir antes do Argo CD aplicar os ExternalSecret
resource "helm_release" "external_secrets" {
  name       = "external-secrets"
  repository = "https://charts.external-secrets.io"
  chart      = "external-secrets"
  version    = var.external_secrets_chart_version
  namespace  = kubernetes_namespace_v1.ns["external-secrets"].metadata[0].name
}

# cofre: uma réplica com disco. Depois de instalar (e a cada reinício) precisa de unseal manual.
resource "helm_release" "openbao" {
  count = var.install_openbao ? 1 : 0

  name       = "openbao"
  repository = "https://openbao.github.io/openbao-helm"
  chart      = "openbao"
  version    = var.openbao_chart_version
  namespace  = kubernetes_namespace_v1.ns["openbao"].metadata[0].name
  # o pod só fica pronto depois do init/unseal; não espere por ele
  wait = false

  values = [yamlencode({
    injector = { enabled = false }
    server = {
      dataStorage = { enabled = true, size = "2Gi" }
    }
  })]
}

# repositório privado: credencial só de leitura
resource "kubernetes_secret_v1" "repo" {
  count = var.repo_token == "" ? 0 : 1

  metadata {
    name      = "shop-repo"
    namespace = kubernetes_namespace_v1.ns["argocd"].metadata[0].name
    labels = {
      "argocd.argoproj.io/secret-type" = "repository"
    }
  }
  data = {
    type     = "git"
    url      = var.repo_url
    username = "git"
    password = var.repo_token
  }
}

# Application raiz: aponta para infra/argocd/apps, que cria as demais
resource "helm_release" "root_app" {
  name       = "shop-root"
  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argocd-apps"
  version    = var.argocd_apps_chart_version
  namespace  = kubernetes_namespace_v1.ns["argocd"].metadata[0].name

  values = [yamlencode({
    applications = {
      shop-root = {
        namespace = "argocd"
        project   = "default"
        source = {
          repoURL        = var.repo_url
          targetRevision = var.revision
          path           = "infra/argocd/apps"
          helm = {
            parameters = [
              { name = "repoURL", value = var.repo_url },
              { name = "revision", value = var.revision },
            ]
          }
        }
        destination = {
          server    = "https://kubernetes.default.svc"
          namespace = "argocd"
        }
        syncPolicy = {
          automated = { prune = true, selfHeal = true }
        }
      }
    }
  })]

  depends_on = [
    helm_release.argocd,
    helm_release.envoy_gateway,
    helm_release.external_secrets,
    helm_release.openbao,
    kubernetes_secret_v1.repo,
    kubernetes_secret_v1.grafana_admin,
    kubernetes_secret_v1.cloudflared_token,
  ]
}
