# The endpoint is checked, not assumed: both sample policies approve exactly
# one destination, and the gateway writes the host it sent to, so any other
# value makes every report carry a destination deviation at high priority.
output "openai_endpoint" {
  description = "Must read https://shop-ai.openai.azure.com/."
  value       = azurerm_cognitive_account.openai.endpoint
}

# The two client IDs part B and part D each pass to their own credential.
# They are deliberately two differently named values and neither is
# AZURE_CLIENT_ID: a credential built without naming a client ID falls back to
# that variable, and the auditor would silently borrow the gateway identity
# along with its write role.
output "gateway_client_id" {
  description = "GATEWAY_CLIENT_ID."
  value       = azurerm_user_assigned_identity.gateway.client_id
}

output "auditor_client_id" {
  description = "AUDITOR_CLIENT_ID."
  value       = azurerm_user_assigned_identity.auditor.client_id
}

output "storage_account_name" {
  description = "The storage account part B writes the event log to and part D reads the retention rule from."
  value       = azurerm_storage_account.logs.name
}

output "deployment_name" {
  description = "The deployment the gateway sends to, which part D reads to know what to check."
  value       = azurerm_cognitive_deployment.chat.name
}

output "app_url" {
  description = "Where the demo is served. Check it answers after a deploy, rather than trusting the deploy."
  value       = "https://${azurerm_linux_web_app.app.default_hostname}"
}
