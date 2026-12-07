// The policy file, transcribed from docs/formats.md section 2, version 1.
// The company writes it; the gateway reads custom_detectors, the auditor reads
// the rules.
export type DeploymentType = 'global' | 'data_zone_eu' | 'regional'

// The four rules the auditor checks. A finding names one of them.
export type Rule =
  | 'approved_destinations'
  | 'allowed_deployment_types'
  | 'never_send'
  | 'max_log_retention_days'

export type Priority = 'high' | 'medium' | 'low'

export type CustomDetector = { pattern: string } | { keywords: string[] }

export type Policy = {
  schema_version: 1
  company: string
  approved_destinations: string[]
  allowed_deployment_types: DeploymentType[]
  never_send: string[]
  max_log_retention_days: number
  custom_detectors?: Record<string, CustomDetector>
  priority: Record<Rule, Priority>
}
