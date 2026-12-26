output "tunnel_token" {
  description = "Passe para a raiz cluster: TF_VAR_tunnel_token"
  value       = data.cloudflare_zero_trust_tunnel_cloudflared_token.shop.token
  sensitive   = true
}

output "hosts" {
  value = local.hosts
}

output "r2_env" {
  description = "Variáveis do R2 para o Secret shop-secrets (as chaves de acesso são criadas no painel)"
  value = var.create_images_bucket ? {
    R2_ACCOUNT_ID = var.account_id
    R2_BUCKET     = cloudflare_r2_bucket.images[0].name
    R2_PUBLIC_URL = "https://${local.images_host}"
  } : null
}
