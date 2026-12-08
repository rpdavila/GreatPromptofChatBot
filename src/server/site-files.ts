import { normalize, resolve, sep } from 'node:path'

// Turns a URL path into a file path, and guarantees one thing: the result is
// inside the site root, or null. This is the whole defence against a request
// reaching a file the site was never meant to serve, which is why it lives
// alone and has its own tests.
//
// It does not reject a path containing "..". A URL path always starts with
// "/", so normalize collapses any leading parent segments at the root:
// "/../../etc/passwd" becomes "/etc/passwd" and lands under the root as
// <root>/etc/passwd, which does not exist. Nothing escapes, and nothing needs
// to be refused for that to be true.
//
// The comparison below is on the resolved path rather than on the text of the
// request, so an encoded "%2e%2e" and a doubled "....//" are already decoded
// and normalised when it runs. It states the invariant rather than relying on
// normalize to keep it: if the path ever did land outside, this is what stops
// it. The separator in the comparison matters, or a sibling folder whose name
// merely starts with the root's would pass.
export function fileFor(siteRoot: string, urlPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    // A malformed escape is not a path.
    return null
  }
  // A NUL byte can truncate a path for whatever reads it next.
  if (decoded.includes('\0')) return null

  const root = resolve(siteRoot)
  const wanted = resolve(root, '.' + normalize(decoded))
  if (wanted !== root && !wanted.startsWith(root + sep)) return null
  return wanted
}
