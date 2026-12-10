resource "azurerm_kubernetes_cluster" "this" {
  name                = var.name
  location            = var.location
  resource_group_name = var.resource_group_name

  dns_prefix              = var.dns_prefix
  kubernetes_version      = var.kubernetes_version
  sku_tier                = var.sku_tier
  node_os_channel_upgrade = "NodeImage"
  oidc_issuer_enabled     = true

  identity {
    type = "SystemAssigned"
  }

  default_node_pool {
    name                 = var.node_pool_name
    vm_size              = var.vm_size
    node_count           = var.node_count
    max_pods             = var.max_pods
    os_disk_size_gb      = var.os_disk_size_gb
    os_disk_type         = "Managed"
    os_sku               = "Ubuntu"
    type                 = "VirtualMachineScaleSets"
    enable_auto_scaling  = false
    orchestrator_version = var.kubernetes_version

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
      key_data = var.ssh_public_key
    }
  }

  tags = var.tags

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
