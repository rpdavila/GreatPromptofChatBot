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

  it('does not count a number that fails Luhn', () => {
    expect(detect('4111 1111 1111 1112').counts).toStrictEqual({})
  })

  it('counts each email address', () => {
    expect(detect('Write to anna.schmidt@example.de and ops@mail.example.com')).toStrictEqual({
      categories: ['email'],
      counts: { email: 2 },
    })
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
