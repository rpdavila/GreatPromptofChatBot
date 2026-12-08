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
// and normalised when it runs. No URL path reaches it: every input the tests
// try is already inside the root by then, and the comparison fires on none of
// them. It is kept as the statement of the invariant, so the guarantee is this
// line and not a reading of what normalize happens to do. The separator is
// part of that statement: without it a sibling whose name merely started with
// the root's would satisfy a prefix test.
export function fileFor(siteRoot: string, urlPath: string): string | null {
  let decoded: string
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    // A malformed escape is not a path.
    return null
  }

  const root = resolve(siteRoot)
  const wanted = resolve(root, '.' + normalize(decoded))
  if (wanted !== root && !wanted.startsWith(root + sep)) return null
  return wanted
}
