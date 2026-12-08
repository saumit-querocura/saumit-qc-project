# Agram's call relay (TURN) on Oracle Cloud's Always Free tier.
#
# Upload this folder (zipped) in Oracle Cloud → Developer Services → Resource Manager → Stacks → Create stack.
# It builds one network and one Ampere (Arm) server running coturn, the standard open-source call relay.
# Everything here fits in Always Free: up to 4 Arm cores / 24 GB, 200 GB of disk and 10 TB of outbound traffic a month.
# Step-by-step guide: README.md in this folder.

terraform {
  required_version = ">= 1.2"
  required_providers {
    oci = { source = "oracle/oci" }
  }
}

provider "oci" {
  region = var.region
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# The newest Canonical Ubuntu 24.04 image that runs on the chosen shape (Arm for A1, x86 for the micro shape).
data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

# ---- network: one public subnet; only the relay's ports are open (no SSH) ------------------------------------
resource "oci_core_vcn" "relay" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.42.0.0/16"]
  display_name   = "agram-relay"
  dns_label      = "agramrelay"
}

resource "oci_core_internet_gateway" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "agram-relay"
  enabled        = true
}

resource "oci_core_route_table" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "agram-relay"
  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.relay.id
  }
}

locals {
  tcp_ports = [
    { min = 80, max = 80, why = "HTTPS certificate check (Let's Encrypt)" },
    { min = 443, max = 443, why = "Relay over TLS: gets through strict firewalls" },
    { min = 3478, max = 3478, why = "Relay (TCP)" },
  ]
  udp_ports = [
    { min = 3478, max = 3478, why = "Relay (UDP)" },
    { min = 49152, max = 65535, why = "Relayed audio and video" },
  ]
}

resource "oci_core_security_list" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "agram-relay"

  egress_security_rules {
    destination = "0.0.0.0/0"
    protocol    = "all"
  }

  dynamic "ingress_security_rules" {
    for_each = local.tcp_ports
    content {
      protocol    = "6"
      source      = "0.0.0.0/0"
      description = ingress_security_rules.value.why
      tcp_options {
        min = ingress_security_rules.value.min
        max = ingress_security_rules.value.max
      }
    }
  }

  dynamic "ingress_security_rules" {
    for_each = local.udp_ports
    content {
      protocol    = "17"
      source      = "0.0.0.0/0"
      description = ingress_security_rules.value.why
      udp_options {
        min = ingress_security_rules.value.min
        max = ingress_security_rules.value.max
      }
    }
  }

  # "Fragmentation needed" messages, so large packets find their way
  ingress_security_rules {
    protocol    = "1"
    source      = "0.0.0.0/0"
    description = "Path MTU discovery"
    icmp_options {
      type = 3
      code = 4
    }
  }
}

resource "oci_core_subnet" "relay" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.relay.id
  cidr_block                 = "10.42.1.0/24"
  display_name               = "agram-relay"
  dns_label                  = "relay"
  route_table_id             = oci_core_route_table.relay.id
  security_list_ids          = [oci_core_security_list.relay.id]
  prohibit_public_ip_on_vnic = false
}

# ---- the relay server ------------------------------------------------------------------------------------
resource "oci_core_instance" "relay" {
  compartment_id      = var.compartment_ocid
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[var.availability_domain_number - 1].name
  display_name        = "agram-relay"
  shape               = var.shape

  dynamic "shape_config" {
    for_each = length(regexall("Flex$", var.shape)) > 0 ? [1] : []
    content {
      ocpus         = var.ocpus
      memory_in_gbs = var.memory_gb
    }
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.relay.id
    assign_public_ip = true
    hostname_label   = "relay"
  }

  source_details {
    source_type             = "image"
    source_id               = data.oci_core_images.ubuntu.images[0].id
    boot_volume_size_in_gbs = 50
  }

  metadata = {
    user_data = base64encode(templatefile("${path.module}/relay-setup.sh", {
      turn_secret  = var.turn_secret
      turn_domain  = var.turn_domain
      max_kbps     = var.max_kbps_per_connection
    }))
  }

  # A new image or setup script later shouldn't rebuild a working relay by surprise.
  lifecycle {
    ignore_changes = [source_details[0].source_id, metadata]
  }
}
