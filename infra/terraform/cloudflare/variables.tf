variable "account_id" {
  description = "ID da conta Cloudflare"
  type        = string
}

variable "zone_id" {
  description = "ID da zona (o domínio já precisa estar no Cloudflare)"
  type        = string
}

variable "domain" {
  description = "Domínio da zona, ex.: minhaloja.com.br"
  type        = string
}

variable "name" {
  description = "Prefixo dos recursos"
  type        = string
  default     = "shop"
}

variable "subdomains" {
  description = "Subdomínios; web, admin e api precisam bater com overlays/production/hosts.yaml"
  type = object({
    web    = optional(string, "loja")
    admin  = optional(string, "painel")
    api    = optional(string, "api")
    images = optional(string, "cdn")
  })
  default = {}
}

variable "origin_service" {
  description = "Destino do túnel dentro do cluster"
  type        = string
  default     = "http://shop-envoy.envoy-gateway-system.svc.cluster.local:80"
}

variable "manage_zone_settings" {
  description = "Força HTTPS e TLS 1.2 na zona inteira"
  type        = bool
  default     = true
}

variable "auth_requests_per_10s" {
  description = "Máximo de chamadas de login/cadastro por IP em 10 s"
  type        = number
  default     = 20
}

variable "create_images_bucket" {
  description = "Cria o bucket R2 e o domínio do CDN (R2 precisa estar ativado na conta)"
  type        = bool
  default     = true
}

variable "admin_emails" {
  description = "E-mails liberados no painel via Cloudflare Access; vazio não cria o Access"
  type        = list(string)
  default     = []
}
