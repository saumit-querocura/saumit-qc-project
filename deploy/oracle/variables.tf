# Resource Manager fills in these three by itself.
variable "tenancy_ocid" {
  type = string
}
variable "compartment_ocid" {
  type = string
}
variable "region" {
  type = string
}

variable "turn_secret" {
  type        = string
  sensitive   = true
  description = "The relay's shared secret: the same value goes in AWS Parameter Store as QC_TURN_SECRET. 32 to 128 letters and digits."
  validation {
    condition     = can(regex("^[A-Za-z0-9]{32,128}$", var.turn_secret))
    error_message = "Use 32 to 128 letters and digits only (the PowerShell line in the guide makes one)."
  }
}

variable "turn_domain" {
  type        = string
  default     = "turn.querocura.com"
  description = "The relay's address. Point an A record for it at the server's public IP (shown when the stack finishes)."
  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.turn_domain))
    error_message = "Use a plain domain name such as turn.querocura.com."
  }
}

variable "shape" {
  type        = string
  default     = "VM.Standard.A1.Flex"
  description = "VM.Standard.A1.Flex (Arm, Always Free up to 4 cores / 24 GB). If Oracle says it is out of capacity, try again later or use VM.Standard.E2.1.Micro."
}

variable "ocpus" {
  type        = number
  default     = 2
  description = "Arm cores (A1 only). Each core brings 1 Gbit/s of network. Always Free: 4 cores in total across your servers."
}

variable "memory_gb" {
  type        = number
  default     = 12
  description = "Memory in GB (A1 only). Always Free: 24 GB in total."
}

variable "availability_domain_number" {
  type        = number
  default     = 1
  description = "Which availability domain (1 in regions that have only one, such as Mumbai and Hyderabad)."
}

variable "max_kbps_per_connection" {
  type        = number
  default     = 4000
  description = "Most traffic one relayed connection may use, in kbit/s each way. Agram's relayed calls use well under this; it stops misuse."
}
