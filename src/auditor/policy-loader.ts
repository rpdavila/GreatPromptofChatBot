import { parse } from 'yaml'

// Transcribed from docs/formats.md section 2, version 1. Local to part C until
// Step 0 (ADR-0002) merges the shared Policy type; replace this one with it then.
export type DeploymentType = 'global' | 'data_zone_eu' | 'regional'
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

export type LoadPolicyResult = { ok: true; policy: Policy } | { ok: false; problems: string[] }

const BUILT_IN_CATEGORIES = ['iban', 'card_number', 'email']
const DEPLOYMENT_TYPES = ['global', 'data_zone_eu', 'regional']
const RULES = ['approved_destinations', 'allowed_deployment_types', 'never_send', 'max_log_retention_days']
const PRIORITIES = ['high', 'medium', 'low']
const FIELDS = ['schema_version', 'company', ...RULES, 'custom_detectors', 'priority']
const MAX_PATTERN_LENGTH = 200

// A bare host name, as the event's destination names a host (docs/formats.md
// section 1): dot-separated labels, so a scheme, path, port or space cannot be
// mistaken for an approved host.
const BARE_HOST = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/

// Reads a policy file. Any problem means no Policy: an audit must not run on
// rules it could only partly read, where a typo would quietly switch one off.
// Every problem is reported, not only the first, and nothing ever throws.
export function loadPolicy(text: string): LoadPolicyResult {
  let parsed: unknown
  try {
    parsed = parse(text)
  } catch (error) {
    // The parser throws for a duplicate key, several documents, a syntax
    // error and an alias bomb; the last is not a YAMLParseError.
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error)
    return { ok: false, problems: [`file: not readable as YAML: ${reason}`] }
  }
  if (!isPlainObject(parsed)) {
    return { ok: false, problems: ['file: must be a mapping of policy fields'] }
  }
  const document = parsed

  const problems: string[] = []
  const field = (name: string): unknown => {
    if (!Object.hasOwn(document, name)) problems.push(`${name}: missing`)
    return document[name]
  }

  for (const name of Object.keys(document)) {
    if (!FIELDS.includes(name)) problems.push(`${name}: not a policy field`)
  }

  const version = field('schema_version')
  if (version !== undefined && version !== 1) {
    // No echo of the value: a YAML alias can make it refer to itself, and
    // serialising that throws.
    problems.push('schema_version: must be 1')
  }

  const company = field('company')
  if (company !== undefined && typeof company !== 'string') problems.push('company: must be text')

  for (const host of stringList(field('approved_destinations'), 'approved_destinations', problems)) {
    if (!BARE_HOST.test(host)) {
      problems.push(`approved_destinations: "${host}" is not a bare host name such as shop-ai.openai.azure.com`)
    }
  }

  for (const type of stringList(field('allowed_deployment_types'), 'allowed_deployment_types', problems)) {
    if (!DEPLOYMENT_TYPES.includes(type)) {
      problems.push(`allowed_deployment_types: "${type}" is not ${DEPLOYMENT_TYPES.join(', ')}`)
    }
  }

  const retention = field('max_log_retention_days')
  if (retention !== undefined && !(typeof retention === 'number' && Number.isInteger(retention) && retention >= 0)) {
    problems.push('max_log_retention_days: must be a whole number of days, 0 or more')
  }

  const customNames = checkCustomDetectors(document.custom_detectors, problems)
  const categories = [...BUILT_IN_CATEGORIES, ...customNames]
  for (const category of stringList(field('never_send'), 'never_send', problems)) {
    if (!categories.includes(category)) {
      problems.push(`never_send: "${category}" is not ${categories.join(', ')}`)
    }
  }

  checkPriority(field('priority'), problems)

  if (problems.length > 0) return { ok: false, problems }
  // Safe: every field was checked above, and an unknown field is a problem,
  // so the parsed document has exactly the Policy shape.
  return { ok: true, policy: document as Policy }
}

function checkCustomDetectors(value: unknown, problems: string[]): string[] {
  if (value === undefined) return []
  if (!isPlainObject(value)) {
    problems.push('custom_detectors: must be a mapping of detector names')
    return []
  }
  for (const [name, detector] of Object.entries(value)) {
    const where = `custom_detectors.${name}`
    if (BUILT_IN_CATEGORIES.includes(name)) problems.push(`${where}: "${name}" is a built-in detector`)
    if (!isPlainObject(detector)) {
      problems.push(`${where}: must have a pattern or keywords`)
      continue
    }
    for (const key of Object.keys(detector)) {
      if (key !== 'pattern' && key !== 'keywords') problems.push(`${where}.${key}: not a detector field`)
    }
    const hasPattern = Object.hasOwn(detector, 'pattern')
    const hasKeywords = Object.hasOwn(detector, 'keywords')
    if (hasPattern === hasKeywords) problems.push(`${where}: must have exactly one of pattern or keywords`)
    if (hasPattern) checkPattern(detector.pattern, `${where}.pattern`, problems)
    if (hasKeywords) {
      const keywords = stringList(detector.keywords, `${where}.keywords`, problems)
      if (Array.isArray(detector.keywords) && detector.keywords.length === 0) {
        problems.push(`${where}.keywords: must not be empty`)
      }
      // Refused at the part C owner's request: under substring matching "" would
      // match every message, and whitespace-only keywords are refused with it.
      if (keywords.some((keyword) => keyword.trim() === '')) {
        problems.push(`${where}.keywords: must not contain an empty or whitespace-only keyword`)
      }
    }
  }
  return Object.keys(value)
}

function checkPattern(pattern: unknown, where: string, problems: string[]): void {
  if (typeof pattern !== 'string') {
    problems.push(`${where}: must be text`)
    return
  }
  if (pattern.length > MAX_PATTERN_LENGTH) {
    problems.push(`${where}: longer than ${MAX_PATTERN_LENGTH} characters`)
    return
  }
  try {
    new RegExp(pattern)
  } catch {
    problems.push(`${where}: not a valid regular expression`)
  }
}

function checkPriority(value: unknown, problems: string[]): void {
  if (value === undefined) return
  if (!isPlainObject(value)) {
    problems.push('priority: must be a mapping of rule names to high, medium or low')
    return
  }
  for (const [rule, priority] of Object.entries(value)) {
    if (!RULES.includes(rule)) problems.push(`priority: "${rule}" is not ${RULES.join(', ')}`)
    else if (typeof priority !== 'string' || !PRIORITIES.includes(priority)) {
      problems.push(`priority.${rule}: must be high, medium or low`)
    }
  }
  for (const rule of RULES) {
    if (!Object.hasOwn(value, rule)) problems.push(`priority: no priority for ${rule}`)
  }
}

// Returns the list when every entry is text. Otherwise it records one problem
// and returns nothing, so the entries are not checked a second time.
function stringList(value: unknown, where: string, problems: string[]): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    problems.push(`${where}: must be a list of text values`)
    return []
  }
  return value
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
