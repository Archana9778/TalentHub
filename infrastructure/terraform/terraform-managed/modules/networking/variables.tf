variable "vnet_name" {
  description = "Name of the virtual network"
  type        = string
}

variable "address_space" {
  description = "Virtual network address space"
  type        = list(string)
}

variable "location" {
  description = "Azure region"
  type        = string
}

variable "resource_group_name" {
  description = "Resource group containing the network"
  type        = string
}

variable "subnets" {
  description = "Map of subnet names to address prefixes"
  type        = map(list(string))
}

variable "tags" {
  description = "Tags applied to networking resources"
  type        = map(string)
  default     = {}
}
