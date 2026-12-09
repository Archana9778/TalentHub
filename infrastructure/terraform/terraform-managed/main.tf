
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

# 1. Existing Resource Group
resource "azurerm_resource_group" "talenthub" {
  name     = "rg-talenthub-mysql"
  location = "centralindia"
}

# 2. Existing Azure Container Registry
resource "azurerm_container_registry" "talenthub" {
  name                = "talenthubregistry2026"
  resource_group_name = azurerm_resource_group.talenthub.name
  location            = "southindia"
  sku                 = "Standard"
  admin_enabled       = false
}

# 3. Existing MySQL Flexible Server
resource "azurerm_mysql_flexible_server" "talenthub" {
  name                = "talenthub-mysql-server"
  resource_group_name = azurerm_resource_group.talenthub.name
  location            = "southindia"
}

# 4. Existing Storage Account
resource "azurerm_storage_account" "talenthub" {
  name                             = "talenthubfiles14"
  resource_group_name              = azurerm_resource_group.talenthub.name
  location                         = "southindia"
  account_tier                     = "Standard"
  account_replication_type         = "LRS"
  account_kind                     = "StorageV2"
  access_tier                      = "Hot"
  https_traffic_only_enabled       = true
  allow_nested_items_to_be_public  = false
  cross_tenant_replication_enabled = false
  min_tls_version                  = "TLS1_2"
}

# 5. Existing User Assigned Identity
resource "azurerm_user_assigned_identity" "talenthub" {
  name                = "talenthub-aci-pull"
  resource_group_name = azurerm_resource_group.talenthub.name
  location            = "southindia"
}

# 6. Existing Azure Kubernetes Service
resource "azurerm_kubernetes_cluster" "talenthub" {
  name                = "talenthub-aks"
  location            = "southindia"
  resource_group_name = azurerm_resource_group.talenthub.name

  dns_prefix              = "talenthub--rg-talenthub-mys-1c4a2f"
  kubernetes_version      = "1.36.5"
  sku_tier                = "Free"
  node_os_channel_upgrade = "NodeImage"
  oidc_issuer_enabled     = true

  identity {
    type = "SystemAssigned"
  }

  default_node_pool {
    name                 = "nodepool1"
    vm_size              = "Standard_D4s_v6"
    node_count           = 1
    max_pods             = 250
    os_disk_size_gb      = 128
    os_disk_type         = "Managed"
    os_sku               = "Ubuntu"
    type                 = "VirtualMachineScaleSets"
    enable_auto_scaling  = false
    orchestrator_version = "1.36.5"

    upgrade_settings {
      max_surge = "10%"
    }
  }

  network_profile {
    network_plugin      = "azure"
    network_plugin_mode = "overlay"
    network_data_plane  = "azure"
    load_balancer_sku   = "standard"
    outbound_type       = "loadBalancer"
    pod_cidr            = "10.244.0.0/16"
    service_cidr        = "10.0.0.0/16"
    dns_service_ip      = "10.0.0.10"

    load_balancer_profile {
      managed_outbound_ip_count = 1
    }
  }

  linux_profile {
    admin_username = "azureuser"

    ssh_key {
      key_data = "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDyq00bq2axc6uUs4V+j5QTLj49dt7PuV03xJBbWY6jkNVSP8+u3n9v6abee//94Y+AGCunNKrCZK/p39qUHXXmdnu3f4e2MdE839JjK4r06o+t8brvXYlED3plSzTBYtq2gbNSRIiHLPtIWFQ0XY8k8r3HtO1exoTr66qx31i2Ia4iEWYbewqViwIrzOZBEM+jZQClnx1kkIvG21X5ZCJJJQ5q1YYZsZq2NniccC0GIKmGVXx9f6uG6vP244MOX6Smm3DFi+CF74q+RxHtLf0YHNjCSicIO83Sf5vgXoRwg0ROPUADJUUT86rwu8Hp+eeFrs4a0juZM3THHVXztzlB"
    }
  }

  # Preserve existing AKS settings
  lifecycle {
    ignore_changes = [
      node_os_channel_upgrade,
      image_cleaner_enabled,
      image_cleaner_interval_hours,
      api_server_authorized_ip_ranges,
      network_profile[0].load_balancer_profile[0].idle_timeout_in_minutes
    ]
  }
}
