// The policy file, transcribed from docs/formats.md section 2, version 1.
// The company writes it; the gateway reads custom_detectors, the auditor reads
// the rules.
// Each list is written once and its type is read back off it, so a value
// added here cannot be a type the policy loader still rejects.
export const DEPLOYMENT_TYPES = ['global', 'data_zone_eu', 'regional'] as const
export type DeploymentType = (typeof DEPLOYMENT_TYPES)[number]

// The four rules the auditor checks. A finding names one of them.
export const RULES = [
  'approved_destinations',
  'allowed_deployment_types',
  'never_send',
  'max_log_retention_days',
] as const
export type Rule = (typeof RULES)[number]

export const PRIORITIES = ['high', 'medium', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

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
