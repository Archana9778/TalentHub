variable "name" {
  description = "MySQL server name"
  type        = string
}

variable "resource_group_name" {
  description = "Resource group name"
  type        = string
}

variable "location" {
  description = "Azure region"
  type        = string
}

variable "administrator_login" {
  description = "MySQL administrator username"
  type        = string
}

variable "administrator_password" {
  description = "MySQL administrator password"
  type        = string
  sensitive   = true
}

variable "sku_name" {
  description = "MySQL server SKU"
  type        = string
  default     = "B_Standard_B1ms"
}

variable "mysql_version" {
  description = "MySQL version"
  type        = string
  default     = "8.0.21"
}

variable "backup_retention_days" {
  description = "Backup retention period"
  type        = number
  default     = 7
}

variable "storage_size_gb" {
  description = "MySQL storage size in GB"
  type        = number
  default     = 20
}

variable "public_network_access_enabled" {
  description = "Enable public network access"
  type        = bool
  default     = true
}

variable "tags" {
  description = "Resource tags"
  type        = map(string)
  default     = {}
}

variable "io_scaling_enabled" {
  description = "Enable MySQL storage IO scaling"
  type        = bool
  default     = true
}

variable "iops" {
  description = "MySQL storage IOPS"
  type        = number
  default     = 360
}
