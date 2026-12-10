variable "name" {
  description = "Azure Container Registry name"
  type        = string
}

variable "resource_group_name" {
  description = "Resource group containing the registry"
  type        = string
}

variable "location" {
  description = "Azure region"
  type        = string
}

variable "sku" {
  description = "ACR SKU"
  type        = string
  default     = "Standard"

  validation {
    condition     = contains(["Basic", "Standard", "Premium"], var.sku)
    error_message = "SKU must be Basic, Standard, or Premium."
  }
}

variable "admin_enabled" {
  description = "Whether the registry admin account is enabled"
  type        = bool
  default     = false
}

variable "tags" {
  description = "Tags applied to the registry"
  type        = map(string)
  default     = {}
}
