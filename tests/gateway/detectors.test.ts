import { describe, expect, it } from 'vitest'
import { createDetector } from '../../src/gateway/detectors'

// The custom detectors of both sample policies.
const detect = createDetector({
  customer_no: { pattern: 'KD-\\d{6}' },
  hr_term: { keywords: ['salary', 'dismissal', 'warning letter'] },
})

describe('the detectors', () => {
  it('finds nothing in a message with no data types', () => {
    expect(detect('Please summarise the meeting notes.')).toStrictEqual({ categories: [], counts: {} })
  })

  it.each([
    ['a compact IBAN', 'Pay to DE89370400440532013000 today'],
    ['a spaced IBAN', 'IBAN: GB82 WEST 1234 5698 7654 32.'],
  ])('finds %s that passes mod-97', (_, text) => {
    expect(detect(text)).toStrictEqual({ categories: ['iban'], counts: { iban: 1 } })
  })

  it.each([
    ['a word', 'Please pay AT61 1904 3002 3457 3201 EUR'],
    ['a currency after a whole number of groups', 'ES91 2100 0418 4502 0005 1332 EUR'],
    ['a year', 'Since AT61 1904 3002 3457 3201 2026 we pay'],
  ])('finds an IBAN followed by %s, which the longest run would fail', (_, text) => {
    expect(detect(text)).toStrictEqual({ categories: ['iban'], counts: { iban: 1 } })
  })

  it('counts two IBANs one after the other', () => {
    expect(detect('DE89370400440532013000 GB82WEST12345698765432').counts).toStrictEqual({ iban: 2 })
  })

  it('does not find an IBAN that runs on into a word', () => {
    expect(detect('DE89370400440532013000abc').counts).toStrictEqual({})
  })

  it('does not count an IBAN-shaped string that fails mod-97', () => {
    expect(detect('DE89370400440532013001').counts).toStrictEqual({})
  })

  it('does not read the digit groups of a spaced IBAN as a card number', () => {
    // A valid IBAN whose 18 digits after the check digits pass Luhn on their own.
    expect(passesLuhnAlone('3704 0044 0532 0130 01')).toBe(true)
    expect(detect('DE62 3704 0044 0532 0130 01').categories).toStrictEqual(['iban'])
  })

  it.each([
    ['a plain card number', '4111111111111111'],
    ['a spaced card number', '4111 1111 1111 1111'],
    ['a dashed card number', '5500-0000-0000-0004'],
  ])('finds %s that passes Luhn', (_, text) => {
    expect(detect(`card ${text} please`)).toStrictEqual({ categories: ['card_number'], counts: { card_number: 1 } })
  })

  it.each([
    ['a short number and a dash', 'Kunde 7 - 4111 1111 1111 1111'],
    ['a number and two spaces', 'Card 12  4111 1111 1111 1111'],
  ])('finds a card number after %s, which end the run before it', (_, text) => {
    expect(detect(text).counts).toStrictEqual({ card_number: 1 })
  })

  it('finds an IBAN after a failed IBAN-shaped token and two spaces', () => {
    expect(detect('AB12  DE89 3704 0044 0532 0130 00').counts).toStrictEqual({ iban: 1 })
  })

  it('finds a card number followed by its CVV', () => {
    expect(detect('4111 1111 1111 1111 123').counts).toStrictEqual({ card_number: 1 })
  })

  it.each([
    ['a list of years', 'Years 2020 2021 2022 2023 2024 2025 2026 2027 2028 2029'],
    ['invoice numbers', 'Rechnung 2024 0001 0002 0003 0004'],
  ])('reads %s as one run, which gets one try at Luhn', (_, text) => {
    expect(detect(text).counts).toStrictEqual({})
  })

  it('does not count a number that fails Luhn', () => {
    expect(detect('4111 1111 1111 1112').counts).toStrictEqual({})
  })

  it('counts each email address', () => {
    expect(detect('Write to anna.schmidt@example.de and ops@mail.example.com')).toStrictEqual({
      categories: ['email'],
      counts: { email: 2 },
    })
  })

  // Where a search starts again: right after a match, even inside a run of
  // address characters, and past a run that failed, never inside it.
  it.each([
    ['a@b.com.c@d.com', 2],
    ['a@b.com+@d.com', 2],
    ['a@b@c.com', 1],
    ['not@an-address x@y.de', 1],
    ['first.last+tag@sub.example.co.uk', 1],
  ])('counts the email addresses in %s as %i', (text, count) => {
    expect(detect(text).counts.email).toBe(count)
  })

  // Matching the pattern from every character of a long run with no @ took
  // seconds at this size.
  it('reads 100 KiB without a space or an @ in well under a second', () => {
    const started = performance.now()
    expect(detect('a'.repeat(100 * 1024)).counts).toStrictEqual({})
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('counts a custom pattern each time it matches', () => {
    expect(detect('Customers KD-123456 and KD-654321, not KD-12')).toStrictEqual({
      categories: ['customer_no'],
      counts: { customer_no: 2 },
    })
  })

  it('counts keywords as substrings with case ignored, a phrase included', () => {
    expect(detect('Her Salary and the WARNING LETTER; see the salarysheet')).toStrictEqual({
      categories: ['hr_term'],
      counts: { hr_term: 3 },
    })
  })

  it('reports several categories at once, with a count for each', () => {
    expect(detect('KD-123456 wants a dismissal letter sent to a@b.de, IBAN DE89370400440532013000')).toStrictEqual({
      categories: ['iban', 'email', 'customer_no', 'hr_term'],
      counts: { iban: 1, email: 1, customer_no: 1, hr_term: 1 },
    })
  })

  it('ignores an empty match of a custom pattern', () => {
    expect(createDetector({ maybe: { pattern: 'x*' } })('abc').counts).toStrictEqual({})
  })
})

function passesLuhnAlone(written: string): boolean {
  return createDetector({})(written).categories.includes('card_number')
}
