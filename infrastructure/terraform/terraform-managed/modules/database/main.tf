resource "azurerm_mysql_flexible_server" "this" {
  name                = var.name
  resource_group_name = var.resource_group_name
  location            = var.location

  administrator_login    = var.administrator_login
  administrator_password = var.administrator_password

  sku_name              = var.sku_name
  version               = var.mysql_version
  backup_retention_days = var.backup_retention_days

  geo_redundant_backup_enabled  = false
  public_network_access_enabled = var.public_network_access_enabled

  storage {
    size_gb            = var.storage_size_gb
    auto_grow_enabled  = false
    io_scaling_enabled = var.io_scaling_enabled
    iops               = var.iops
  }

  tags = var.tags
}
