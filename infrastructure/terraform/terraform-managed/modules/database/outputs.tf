output "id" {
  description = "MySQL server resource ID"
  value       = azurerm_mysql_flexible_server.this.id
}

output "name" {
  description = "MySQL server name"
  value       = azurerm_mysql_flexible_server.this.name
}

output "fqdn" {
  description = "MySQL server FQDN"
  value       = azurerm_mysql_flexible_server.this.fqdn
}
