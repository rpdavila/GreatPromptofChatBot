// Fixtures for the review verdict reader, the prose-only rule and the pre-push
// refusal of main.
//
// The verdict reader decides whether a review said SHIP. A loose reading turns
// a NO-SHIP into a pass, so each way a transcript can mislead is pinned here.
//
// prose-only.sh decides whether a diff owes a security pass. Reading one code
// file as prose waives the pass that was supposed to read it, so the boundary
// is pinned too - in both directions.

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { posixShell } from './posix-shell.ts'

const READER = join(process.cwd(), 'scripts/read-review-verdict.sh')
const PRE_PUSH = join(process.cwd(), '.githooks/pre-push')
const PROSE_ONLY = join(process.cwd(), 'scripts/prose-only.sh')
const SH = posixShell('sh')
const temps: string[] = []

function transcript(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'verdict-'))
  temps.push(dir)
  const file = join(dir, 'review.txt')
  writeFileSync(file, text)
  return file
}

function verdict(file: string): string {
  return execFileSync(SH, [READER, file], { encoding: 'utf8' }).trim()
}

afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true })
})

// Each case starts real shells and git; on Windows (Git Bash) one spawn takes
// about a second, so a case with several runs needs more than the 5 s default.
const SPAWN_TIMEOUT = { timeout: 30_000 }

describe('read-review-verdict.sh', SPAWN_TIMEOUT, () => {
  it('reads SHIP and NO-SHIP from the last line', () => {
    expect(verdict(transcript('All good.\n\nVERDICT: SHIP\n'))).toBe('SHIP')
    expect(verdict(transcript('One blocker.\nVERDICT: NO-SHIP\n\n'))).toBe('NO-SHIP')
  })

  it('never reads a pass out of a transcript that also says NO-SHIP', () => {
    expect(verdict(transcript('VERDICT: SHIP\nthen five blockers\nVERDICT: NO-SHIP\n'))).toBe('INVALID')
  })

  it('is INVALID when the verdict is not the last line, or missing', () => {
    expect(verdict(transcript('VERDICT: SHIP\nbut one more thought\n'))).toBe('INVALID')
    expect(verdict(transcript('no verdict at all\n'))).toBe('INVALID')
    expect(verdict(join(tmpdir(), 'does-not-exist.txt'))).toBe('INVALID')
  })
})

// Git exports GIT_DIR into hooks; the throwaway repositories below must never be
// confused with the real one.
const ENV: NodeJS.ProcessEnv = { ...process.env }
for (const name of Object.keys(ENV)) {
  if (name.startsWith('GIT_')) delete ENV[name]
}
ENV.GIT_CONFIG_GLOBAL = '/dev/null'
ENV.GIT_CONFIG_NOSYSTEM = '1'

describe('scripts/prose-only.sh', SPAWN_TIMEOUT, () => {
  // One throwaway repository, one commit per case, all measured from the root.
  const dir = mkdtempSync(join(tmpdir(), 'prose-only-'))
  temps.push(dir)
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: ENV }).trim()
  git('init', '--quiet', '--initial-branch', 'feature')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  git('commit', '--quiet', '--allow-empty', '-m', 'root')
  const base = git('rev-parse', 'HEAD')
  const chr10 = String.fromCharCode(10)

  // Commits one file per path and returns the new sha. Every case branches off
  // `base`, so the diff under test is exactly the files named here.
  function commit(paths: string[]): string {
    git('checkout', '--quiet', base)
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), 'content\n')
    }
    git('add', '--all')
    git('commit', '--quiet', '-m', paths.join(' '))
    return git('rev-parse', 'HEAD')
  }

  function proseOnly(head: string): boolean {
    return spawnSync(SH, [PROSE_ONLY, base, head], { cwd: dir, env: ENV }).status === 0
  }

  it('waives the security pass for prose', () => {
    expect(proseOnly(commit(['WORK_LOG.md']))).toBe(true)
    expect(proseOnly(commit(['README.md', 'docs/adr/ADR-0003.md', 'rules/secrets.md']))).toBe(true)
  })

  it('does not waive it for code, config or the files an agent obeys', () => {
    for (const path of [
      'src/main.tsx',
      'scripts/review.sh',
      '.githooks/pre-push',
      '.github/workflows/ci.yml',
      'AGENTS.md',
      '.claude/agents/reviewer.md',
      'samples/events.jsonl',
      'package.json',
    ]) {
      expect(proseOnly(commit([path]))).toBe(false)
    }
  })

  // The waiver is about prose, not about a location. A shell `case` glob `*`
  // matches `/`, so `docs/*` would have waived every file type under docs/.
  it('does not waive a code or config file that sits in a prose folder', () => {
    for (const path of ['docs/lab-setup.ps1', 'docs/ci-extra.yml', 'rules/check.sh']) {
      expect(proseOnly(commit([path]))).toBe(false)
    }
  })

  // `git diff --name-only` prints ONLY a rename's destination, so without
  // --no-renames this diff would look like one prose file while it deletes a
  // script. Verified on git 2.55.
  it('does not waive a script renamed into a prose folder as Markdown', () => {
    git('checkout', '--quiet', base)
    mkdirSync(join(dir, 'docs'), { recursive: true })
    writeFileSync(join(dir, 'tool.sh'), 'echo hi' + chr10)
    git('add', '--all')
    git('commit', '--quiet', '-m', 'add tool')
    const withTool = git('rev-parse', 'HEAD')
    git('mv', 'tool.sh', 'docs/tool.md')
    git('commit', '--quiet', '-m', 'rename tool into docs')
    const renamed = git('rev-parse', 'HEAD')

    expect(spawnSync(SH, [PROSE_ONLY, withTool, renamed], { cwd: dir, env: ENV }).status).toBe(1)
  })

  it('does not waive it when one code file rides along with the prose', () => {
    expect(proseOnly(commit(['README.md', 'docs/formats.md', 'src/main.tsx']))).toBe(false)
  })

  it('waives nothing when there is no diff at all', () => {
    expect(proseOnly(base)).toBe(false)
  })
})

describe('.githooks/pre-push', SPAWN_TIMEOUT, () => {
  it('does not vouch for a commit while an untracked file sits beside it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pre-push-'))
    temps.push(dir)
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: ENV }).trim()
    git('init', '--quiet', '--initial-branch', 'feature')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'test')
    git('commit', '--quiet', '--allow-empty', '-m', 'root')
    writeFileSync(join(dir, 'helper.ts'), 'export const forgotten = true\n')
    const sha = git('rev-parse', 'HEAD')

    const run = spawnSync(SH, [PRE_PUSH, 'origin', 'url'], {
      cwd: dir,
      env: ENV,
      input: `refs/heads/feature ${sha} refs/heads/feature ${'0'.repeat(40)}\n`,
      encoding: 'utf8',
    })

    expect(run.status).toBe(0)
    expect(run.stderr).toContain('NOT VERIFIED')
  })

  it('refuses a push to main and names the way forward', () => {
    const sha = 'a'.repeat(40)
    let status = 0
    let stderr = ''
    try {
      execFileSync(SH, [PRE_PUSH, 'origin', 'url'], {
        input: `refs/heads/feature ${sha} refs/heads/main ${'0'.repeat(40)}\n`,
        stdio: 'pipe',
      })
    } catch (err) {
      status = (err as { status?: number }).status ?? 1
      stderr = String((err as { stderr?: Buffer }).stderr ?? '')
    }
    expect(status).toBe(1)
    expect(stderr).toContain('pull request')
  })
})
