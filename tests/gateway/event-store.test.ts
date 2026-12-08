import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createLocalFileStore } from '../../src/gateway/event-store'

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'event-store-'))
  const seed = join(dir, 'seed.jsonl')
  writeFileSync(seed, 'seed line\n')
  return { dir, seed }
}

describe('the local file event store', () => {
  it('starts a missing log as a copy of the seed, creating its folder', async () => {
    const { dir, seed } = folder()
    const path = join(dir, 'data', 'events.jsonl')
    const store = createLocalFileStore(path, seed)
    expect(await store.read()).toBe('seed line\n')
    expect(readFileSync(path, 'utf8')).toBe('seed line\n')
  })

  it('never overwrites a log that already exists', async () => {
    const { dir, seed } = folder()
    const path = join(dir, 'events.jsonl')
    writeFileSync(path, 'own line\n')
    expect(await createLocalFileStore(path, seed).read()).toBe('own line\n')
  })

  it('reads the file as it is at the time of the read', async () => {
    const { dir, seed } = folder()
    const path = join(dir, 'events.jsonl')
    const store = createLocalFileStore(path, seed)
    writeFileSync(path, 'later line\n')
    expect(await store.read()).toBe('later line\n')
  })

  it('appends one JSON line per event, after what is already there', async () => {
    const { dir, seed } = folder()
    const path = join(dir, 'events.jsonl')
    const store = createLocalFileStore(path, seed)
    const event = {
      schema_version: 1 as const,
      request_id: 'r1',
      time: '2026-12-08T10:00:00Z',
      user: 'staff-dev',
      destination: 'fake-model.invalid',
      categories: ['iban'],
      counts: { iban: 1 },
    }
    await store.append(event)
    await store.append({ ...event, request_id: 'r2' })
    const lines = (await store.read()).split('\n')
    expect(lines[0]).toBe('seed line')
    expect(JSON.parse(lines[1])).toStrictEqual(event)
    expect(JSON.parse(lines[2]).request_id).toBe('r2')
    expect(lines[3]).toBe('')
  })

  it('refuses to start without a seed when the log is missing', () => {
    const { dir } = folder()
    expect(() => createLocalFileStore(join(dir, 'events.jsonl'), join(dir, 'no-seed.jsonl'))).toThrow()
  })
})
