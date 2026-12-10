variable "name" {
  description = "AKS cluster name"
  type        = string
}

variable "location" {
  description = "Azure region"
  type        = string
}

variable "resource_group_name" {
  description = "Resource group name"
  type        = string
}

variable "dns_prefix" {
  description = "DNS prefix for AKS"
  type        = string
}

variable "kubernetes_version" {
  description = "Kubernetes version"
  type        = string
}

variable "sku_tier" {
  description = "AKS pricing tier"
  type        = string
  default     = "Free"
}

variable "node_pool_name" {
  description = "Default node pool name"
  type        = string
  default     = "nodepool1"
}

variable "vm_size" {
  description = "AKS node virtual machine size"
  type        = string
}

variable "node_count" {
  description = "Number of AKS nodes"
  type        = number
  default     = 1
}

variable "max_pods" {
  description = "Maximum pods per node"
  type        = number
  default     = 250
}

variable "os_disk_size_gb" {
  description = "Node OS disk size"
  type        = number
  default     = 128
}

variable "ssh_public_key" {
  description = "SSH public key for Linux nodes"
  type        = string
}

variable "tags" {
  description = "Tags applied to AKS"
  type        = map(string)
  default     = {}
}
