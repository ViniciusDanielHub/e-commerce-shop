variable "kubeconfig" {
  type    = string
  default = "~/.kube/config"
}

variable "kube_context" {
  description = "Obrigatório, para nunca aplicar no cluster errado"
  type        = string
}

variable "repo_url" {
  description = "URL HTTPS do repositório Git que o Argo CD observa"
  type        = string
}

variable "revision" {
  type    = string
  default = "main"
}

variable "repo_token" {
  description = "Token de leitura, só para repositório privado"
  type        = string
  default     = ""
  sensitive   = true
}

variable "tunnel_token" {
  description = "Saída tunnel_token da raiz cloudflare"
  type        = string
  sensitive   = true
}

variable "envoy_gateway_version" {
  type    = string
  default = "v1.9.1"
}

variable "argocd_chart_version" {
  type    = string
  default = "10.20.14"
}

variable "argocd_apps_chart_version" {
  type    = string
  default = "2.0.10"
}

variable "external_secrets_chart_version" {
  type    = string
  default = "2.13.0"
}

variable "install_openbao" {
  description = "false se você já tem um OpenBao/Vault (ajuste o endereço em external-secrets.yaml)"
  type        = bool
  default     = true
}

variable "openbao_chart_version" {
  type    = string
  default = "0.30.9"
}
