terraform {
  required_version = ">= 1.5.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 3.90"
    }
  }
}

provider "azurerm" {
  features {}
}

# Move existing resources into reusable modules.
moved {
  from = azurerm_resource_group.talenthub
  to   = module.resource_group.azurerm_resource_group.this
}

moved {
  from = azurerm_container_registry.talenthub
  to   = module.acr.azurerm_container_registry.this
}

moved {
  from = azurerm_kubernetes_cluster.talenthub
  to   = module.aks.azurerm_kubernetes_cluster.this
}

moved {
  from = azurerm_storage_account.talenthub
  to   = module.storage.azurerm_storage_account.this
}

moved {
  from = azurerm_user_assigned_identity.talenthub
  to   = module.identity.azurerm_user_assigned_identity.this
}

# 1. Existing Resource Group
module "resource_group" {
  source   = "./modules/resource-group"
  name     = "rg-talenthub-mysql"
  location = "centralindia"
}

# 2. Existing Azure Container Registry
module "acr" {
  source              = "./modules/acr"
  name                = "talenthubregistry2026"
  resource_group_name = module.resource_group.name
  location            = "southindia"
  sku                 = "Standard"
  admin_enabled       = false
}

# 3. Existing MySQL Flexible Server
# Kept at its original Terraform address to preserve
# its existing password and storage configuration.
resource "azurerm_mysql_flexible_server" "talenthub" {
  name                = "talenthub-mysql-server"
  resource_group_name = module.resource_group.name
  location            = "southindia"
}

# 4. Existing Storage Account
module "storage" {
  source                           = "./modules/storage"
  name                             = "talenthubfiles14"
  resource_group_name              = module.resource_group.name
  location                         = "southindia"
  account_tier                     = "Standard"
  replication_type                 = "LRS"
  account_kind                     = "StorageV2"
  access_tier                      = "Hot"
  https_only                       = true
  min_tls_version                  = "TLS1_2"
  allow_nested_items_to_be_public  = false
  cross_tenant_replication_enabled = false
}

# 5. Existing User Assigned Identity
module "identity" {
  source              = "./modules/identity"
  name                = "talenthub-aci-pull"
  resource_group_name = module.resource_group.name
  location            = "southindia"
}

# 6. Existing AKS Cluster
module "aks" {
  source              = "./modules/aks"
  name                = "talenthub-aks"
  resource_group_name = module.resource_group.name
  location            = "southindia"

  dns_prefix         = "talenthub--rg-talenthub-mys-1c4a2f"
  kubernetes_version = "1.36.5"
  sku_tier           = "Free"

  node_pool_name  = "nodepool1"
  vm_size         = "Standard_D4s_v6"
  node_count      = 1
  max_pods        = 250
  os_disk_size_gb = 128

  ssh_public_key = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDyq00bq2axc6uUs4V+j5QTLj49dt7PuV03xJBbWY6jkNVSP8+u3n9v6abee//94Y+AGCunNKrCZK/p39qUHXXmdnu3f4e2MdE839JjK4r06o+t8brvXYlED3plSzTBYtq2gbNSRIiHLPtIWFQ0XY8k8r3HtO1exoTr66qx31i2Ia4iEWYbewqViwIrzOZBEM+jZQClnx1kkIvG21X5ZCJJJQ5q1YYZsZq2NniccC0GIKmGVXx9f6uG6vP244MOX6Smm3DFi+CF74q+RxHtLf0YHNjCSicIO83Sf5vgXoRwg0ROPUADJUUT86rwu8Hp+eeFrs4a0juZM3THHVXztzlB"
}
