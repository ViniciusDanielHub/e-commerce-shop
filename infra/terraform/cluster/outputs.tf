output "grafana_password" {
  description = "Usuário admin. Acesso: kubectl -n observability port-forward svc/grafana 3002:3000"
  value       = random_password.grafana.result
  sensitive   = true
}
