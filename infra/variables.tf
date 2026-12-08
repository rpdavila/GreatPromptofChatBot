# Only four. Everything else in main.tf is a decision from
# docs/adr/ADR-0004-azure-demo-decisions.md written down once, not a knob:
# changing the region, the model, the retention or the deployment type changes
# what the demo shows, so it changes the ADR first.

variable "subscription_id" {
  description = "The subscription the resources are created in. Not committed: it identifies the owner's account."
  type        = string
}

variable "budget_contact_emails" {
  description = "Who the budget alert emails. Not committed: it is a personal address."
  type        = list(string)
}

variable "budget_start_date" {
  description = "First day of a month, in RFC3339. Azure rejects anything else, and changing it replaces the budget."
  type        = string
  default     = "2026-12-01T00:00:00Z"
}

variable "budget_end_date" {
  description = "When the budget stops, in RFC3339."
  type        = string
  default     = "2027-12-01T00:00:00Z"
}
