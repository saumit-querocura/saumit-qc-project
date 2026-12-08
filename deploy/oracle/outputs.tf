output "relay_public_ip" {
  description = "Point the A record of the relay's address (turn.querocura.com) here, DNS only (not proxied)."
  value       = oci_core_instance.relay.public_ip
}

output "agram_turn_url" {
  description = "Put this in AWS Parameter Store as QC_TURN_URL."
  value       = "turn:${var.turn_domain}:3478?transport=udp,turn:${var.turn_domain}:3478?transport=tcp,turns:${var.turn_domain}:443?transport=tcp"
}
