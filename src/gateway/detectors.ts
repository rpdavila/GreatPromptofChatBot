import type { CustomDetector } from '../shared/policy'

// What the gateway looks for in a message (docs/formats.md section 2): the
// three built-in data types and the policy's custom detectors. Only the
// categories found and how often go into the event; the text does not.
export type Detection = { categories: string[]; counts: Record<string, number> }
export type Detect = (text: string) => Detection

// An IBAN as written: two letters, two check digits, then groups of four,
// spaced or not. Checked with mod-97 (docs/formats.md section 2), and 15 to
// 34 characters long once the spaces are gone.
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g
// 13 to 19 digits, spaced or dashed. Checked with Luhn.
const CARD_NUMBER = /\b\d(?:[ -]?\d){12,18}\b/g
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g

export function createDetector(custom: Record<string, CustomDetector>): Detect {
  const customCounters = Object.entries(custom).map(([name, detector]) => [name, counterFor(detector)] as const)
  return (text) => {
    const ibans = [...text.matchAll(IBAN)].filter((match) => isIban(match[0]))
    // An IBAN's own digit groups can pass Luhn, so they are not read again as
    // a card number.
    let rest = text
    for (const match of ibans) rest = rest.replace(match[0], ' '.repeat(match[0].length))
    const found: [string, number][] = [
      ['iban', ibans.length],
      ['card_number', [...rest.matchAll(CARD_NUMBER)].filter((match) => passesLuhn(match[0])).length],
      ['email', [...text.matchAll(EMAIL)].length],
      ...customCounters.map(([name, count]) => [name, count(text)] as [string, number]),
    ]
    const present = found.filter(([, n]) => n > 0)
    return { categories: present.map(([name]) => name), counts: Object.fromEntries(present) }
  }
}

function counterFor(detector: CustomDetector): (text: string) => number {
  if ('pattern' in detector) {
    const pattern = new RegExp(detector.pattern, 'g')
    return (text) => [...text.matchAll(pattern)].filter((match) => match[0] !== '').length
  }
  // Substring, case ignored: the policy loader refuses an empty keyword for
  // exactly this reading (src/auditor/policy-loader.ts).
  const keywords = detector.keywords.map((keyword) => keyword.toLowerCase())
  return (text) => {
    const lower = text.toLowerCase()
    return keywords.reduce((sum, keyword) => sum + lower.split(keyword).length - 1, 0)
  }
}

function isIban(written: string): boolean {
  const iban = written.replace(/ /g, '')
  if (iban.length < 15 || iban.length > 34) return false
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let remainder = 0
  for (const char of rearranged) {
    // A is 10, B is 11 and so on; digits stand for themselves.
    const value = char >= 'A' ? String(char.charCodeAt(0) - 55) : char
    remainder = Number(`${remainder}${value}`) % 97
  }
  return remainder === 1
}

function passesLuhn(written: string): boolean {
  const digits = written.replace(/[ -]/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}
