import { constants, copyFileSync, mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

// Where the event log is kept. The gateway holds one of these and never knows
// whether it is a local file or, later, Blob Storage (ADR-0002). A read that
// fails throws; the gateway answers that as upstream_unavailable.
export type EventStore = {
  // The whole log as JSON Lines text, which is what the auditor reads.
  read(): Promise<string>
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
  }
}
