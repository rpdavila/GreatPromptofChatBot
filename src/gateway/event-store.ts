import { constants, copyFileSync, mkdirSync } from 'node:fs'
import { appendFile, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Event } from '../shared/event'

// Where the event log is kept. The gateway holds one of these and never knows
// whether it is a local file or, later, Blob Storage (ADR-0002). A read or a
// write that fails throws; the gateway answers that as upstream_unavailable.
export type EventStore = {
  // The whole log as JSON Lines text, which is what the auditor reads.
  read(): Promise<string>
  // One line at the end of the log (docs/formats.md section 1).
  append(event: Event): Promise<void>
}

// The demo's local log (docs/project-brief.md, "Where the logs are stored").
// When the file does not exist yet it starts as a copy of `seedPath`, so a
// fresh checkout shows the example events; deleting the file and restarting
// the server resets it.
export function createLocalFileStore(path: string, seedPath: string): EventStore {
  mkdirSync(dirname(path), { recursive: true })
  try {
    // An existing log is never overwritten by the seed.
    copyFileSync(seedPath, path, constants.COPYFILE_EXCL)
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
  }
  return {
    read: () => readFile(path, 'utf8'),
    append: (event) => appendFile(path, `${JSON.stringify(event)}\n`, 'utf8'),
  }
}
