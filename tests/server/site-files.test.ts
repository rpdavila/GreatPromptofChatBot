import { describe, expect, it } from 'vitest'
import { resolve, sep } from 'node:path'
import { fileFor } from '../../src/server/site-files'

// fileFor is the only thing standing between a URL and a file the site was
// never meant to serve. The property worth testing is not "it refuses dots",
// which it does not do, but "whatever it returns is inside the root".

const root = resolve('/srv/site')
// Written this way so the source carries one backslash and no escape.
const BACKSLASH = String.fromCharCode(92)

function insideRoot(path: string | null): boolean {
  if (path === null) return true
  return path === root || path.startsWith(root + sep)
}

describe('fileFor', () => {
  it('maps a normal path to a file inside the root', () => {
    expect(fileFor(root, '/assets/index.js')).toBe(resolve(root, 'assets', 'index.js'))
  })

  it('maps the root itself to the root', () => {
    expect(fileFor(root, '/')).toBe(root)
  })

  it.each([
    ['a parent segment', '/../package.json'],
    ['several parent segments', '/../../../etc/passwd'],
    ['a parent segment after a real folder', '/assets/../../package.json'],
    ['an encoded parent segment', '/%2e%2e/package.json'],
    ['an encoded separator', '/..%2fpackage.json'],
    ['a doubled parent segment', '/....//package.json'],
    ['a sibling whose name starts with the root', '/../site-other/secret'],
    ['a Windows separator', '/..' + BACKSLASH + 'package.json'],
  ])('keeps %s inside the root', (_name, path) => {
    expect(insideRoot(fileFor(root, path))).toBe(true)
  })

  it('never climbs to the parent of the root', () => {
    // The one outcome that would matter: a real file next to the site folder.
    expect(fileFor(root, '/../package.json')).not.toBe(resolve(root, '..', 'package.json'))
  })

  it('refuses a malformed escape rather than throwing', () => {
    expect(fileFor(root, '/%zz')).toBeNull()
  })

  it('refuses a NUL byte, which can truncate a path downstream', () => {
    expect(fileFor(root, '/index.html%00.png')).toBeNull()
  })
})
