import type { CustomDetector } from '../shared/policy'

// What the gateway looks for in a message (docs/formats.md section 2): the
// three built-in data types and the policy's custom detectors. Only the
// categories found and how often go into the event; the text does not.
export type Detection = { categories: string[]; counts: Record<string, number> }
export type Detect = (text: string) => Detection

const LOCAL_PART = /[A-Za-z0-9._%+-]+/g
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/y

// How a number is written in a message: groups of characters, separated by
// single spaces (or dashes, for a card). A regular expression alone takes the
// longest run, which then fails its checksum when a word or a number follows,
// as in "AT61 1904 3002 3457 3201 EUR" or a card number followed by its CVV.
// So each run is cut at every group boundary, longest first, and the first
// cut that passes the checksum is the match.
type Written = { start: RegExp; char: RegExp; separators: string; min: number; max: number; valid: (compact: string) => boolean }

// Two letters, two check digits, then letters and digits: 15 to 34 in all,
// checked with mod-97 (docs/formats.md section 2).
const IBAN: Written = { start: /\b[A-Z]{2}\d{2}/g, char: /[A-Z0-9]/, separators: ' ', min: 15, max: 34, valid: isIban }
// 13 to 19 digits, checked with Luhn.
const CARD_NUMBER: Written = { start: /\b\d/g, char: /\d/, separators: ' -', min: 13, max: 19, valid: passesLuhn }

export function createDetector(custom: Record<string, CustomDetector>): Detect {
  const customCounters = Object.entries(custom).map(([name, detector]) => [name, counterFor(detector)] as const)
  return (text) => {
    const ibans = find(text, IBAN)
    // An IBAN's own digit groups can pass Luhn, so they are not read again as
    // a card number.
    let rest = text
    for (const [start, end] of ibans) rest = rest.slice(0, start) + ' '.repeat(end - start) + rest.slice(end)
    const found: [string, number][] = [
      ['iban', ibans.length],
      ['card_number', find(rest, CARD_NUMBER).length],
      ['email', countEmails(text)],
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

// The same count as matching EMAIL with the g flag, without its cost on a long
// run with no @: that search starts again at every character of the run, so
// its time grows with the square of the run's length. `@` cannot be in a local
// part, so every start inside one run needs the @ at the run's end, and if the
// run's first character fails, the rest of the run fails too.
function countEmails(text: string): number {
  let count = 0
  LOCAL_PART.lastIndex = 0
  for (let run = LOCAL_PART.exec(text); run; run = LOCAL_PART.exec(text)) {
    EMAIL.lastIndex = run.index
    if (EMAIL.test(text)) {
      count++
      LOCAL_PART.lastIndex = EMAIL.lastIndex
    }
  }
  return count
}

// The [start, end) of each match in the text.
function find(text: string, written: Written): [number, number][] {
  const found: [number, number][] = []
  let free = 0
  for (const match of text.matchAll(written.start)) {
    if (match.index < free) continue
    // The run's characters without separators, and each place a group ends:
    // [characters so far, position in the text just after the group].
    let compact = ''
    const groupEnds: [number, number][] = []
    let at = match.index
    const inRun = (i: number) =>
      written.char.test(text[i] ?? '') || (written.separators.includes(text[i] ?? '') && written.char.test(text[i + 1] ?? ''))
    while (at < text.length && compact.length < written.max) {
      if (written.char.test(text[at])) {
        compact += text[at++]
        const next = text[at]
        const continues = next !== undefined && written.char.test(next)
        // A group ends at a separator or where the word ends, never inside a
        // word such as "...3000abc".
        if (!continues && (next === undefined || !/\w/.test(next) || written.separators.includes(next))) {
          groupEnds.push([compact.length, at])
        }
      } else if (inRun(at)) {
        at++
      } else {
        break
      }
    }
    const hit = groupEnds.reverse().find(([length]) => length >= written.min && written.valid(compact.slice(0, length)))
    if (hit) {
      found.push([match.index, hit[1]])
      free = hit[1]
      continue
    }
    // A run that failed is used up whole. Starting again at each of its inner
    // groups would give a list of years or invoice numbers many tries at
    // Luhn, each passing one time in ten. The rest of the run past `max` is
    // skipped by the run's own rule, so nothing after the run is skipped.
    while (at < text.length && inRun(at)) at++
    free = at
  }
  return found
}

function isIban(iban: string): boolean {
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let remainder = 0
  for (const char of rearranged) {
    // A is 10, B is 11 and so on; digits stand for themselves.
    const value = char >= 'A' ? String(char.charCodeAt(0) - 55) : char
    remainder = Number(`${remainder}${value}`) % 97
  }
  return remainder === 1
}

function passesLuhn(digits: string): boolean {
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
