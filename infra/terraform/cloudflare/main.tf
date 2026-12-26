# Borda da loja no Cloudflare: túnel, DNS, TLS, cache, limite de requisições e bucket de imagens.
# Autenticação: export CLOUDFLARE_API_TOKEN=...
terraform {
  required_version = ">= 1.6"
  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}

provider "cloudflare" {}

locals {
  hosts = {
    web   = "${var.subdomains.web}.${var.domain}"
    admin = "${var.subdomains.admin}.${var.domain}"
    api   = "${var.subdomains.api}.${var.domain}"
  }
  images_host = "${var.subdomains.images}.${var.domain}"
}

# ---------- túnel e DNS ----------
resource "random_bytes" "tunnel_secret" {
  length = 32
}

resource "cloudflare_zero_trust_tunnel_cloudflared" "shop" {
  account_id    = var.account_id
  name          = var.name
  config_src    = "cloudflare"
  tunnel_secret = random_bytes.tunnel_secret.base64
}

resource "cloudflare_zero_trust_tunnel_cloudflared_config" "shop" {
  account_id = var.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.shop.id
  config = {
    # o Envoy escolhe a rota pelo Host; o último item é obrigatório e recusa o resto
    ingress = concat(
      [for host in values(local.hosts) : { hostname = host, service = var.origin_service }],
      [{ service = "http_status:404" }],
    )
  }
}

data "cloudflare_zero_trust_tunnel_cloudflared_token" "shop" {
  account_id = var.account_id
  tunnel_id  = cloudflare_zero_trust_tunnel_cloudflared.shop.id
}

resource "cloudflare_dns_record" "app" {
  for_each = local.hosts
  zone_id  = var.zone_id
  name     = each.value
  type     = "CNAME"
  content  = "${cloudflare_zero_trust_tunnel_cloudflared.shop.id}.cfargotunnel.com"
  proxied  = true
  ttl      = 1
}

# ---------- TLS (valem para a ZONA inteira) ----------
resource "cloudflare_zone_setting" "tls" {
  for_each = var.manage_zone_settings ? {
    always_use_https = "on"
    min_tls_version  = "1.2"
  } : {}
  zone_id    = var.zone_id
  setting_id = each.key
  value      = each.value
}

# ---------- cache ----------
# A zona aceita um só ruleset por fase. Se já existir um, importe-o antes do apply.
resource "cloudflare_ruleset" "cache" {
  zone_id = var.zone_id
  name    = "${var.name}-cache"
  kind    = "zone"
  phase   = "http_request_cache_settings"

  rules = [
    {
      ref         = "bypass_dynamic"
      description = "API e painel nunca são guardados em cache"
      expression  = "http.host in {\"${local.hosts.api}\" \"${local.hosts.admin}\"}"
      action      = "set_cache_settings"
      action_parameters = {
        cache = false
      }
    },
    {
      ref         = "cache_images"
      description = "Imagens têm o hash do conteúdo no nome: respeita o Cache-Control da origem"
      expression  = "http.host eq \"${local.images_host}\""
      action      = "set_cache_settings"
      action_parameters = {
        cache    = true
        edge_ttl = { mode = "respect_origin" }
      }
    },
  ]
}

# ---------- limite de requisições ----------
# Valores aceitos no plano Free (1 regra, janela e bloqueio de 10 s). Webhooks ficam de fora.
resource "cloudflare_ruleset" "rate_limit" {
  zone_id = var.zone_id
  name    = "${var.name}-rate-limit"
  kind    = "zone"
  phase   = "http_ratelimit"

  rules = [{
    ref         = "auth_bruteforce"
    description = "Força bruta em login e cadastro"
    expression  = "starts_with(http.request.uri.path, \"/api/auth/\")"
    action      = "block"
    ratelimit = {
      characteristics     = ["cf.colo.id", "ip.src"]
      period              = 10
      requests_per_period = var.auth_requests_per_10s
      mitigation_timeout  = 10
    }
  }]
}

# ---------- imagens (R2) ----------
resource "cloudflare_r2_bucket" "images" {
  count      = var.create_images_bucket ? 1 : 0
  account_id = var.account_id
  name       = "${var.name}-images"
}

resource "cloudflare_r2_custom_domain" "images" {
  count       = var.create_images_bucket ? 1 : 0
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.images[0].name
  domain      = local.images_host
  zone_id     = var.zone_id
  enabled     = true
  min_tls     = "1.2"
}

# ---------- painel atrás do Cloudflare Access (opcional) ----------
resource "cloudflare_zero_trust_access_application" "admin" {
  count            = length(var.admin_emails) > 0 ? 1 : 0
  account_id       = var.account_id
  name             = "${var.name}-painel"
  type             = "self_hosted"
  domain           = local.hosts.admin
  session_duration = "8h"

  policies = [{
    name       = "administradores"
    decision   = "allow"
    precedence = 1
    include    = [for e in var.admin_emails : { email = { email = e } }]
  }]
}
