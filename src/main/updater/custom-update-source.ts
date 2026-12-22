import { parse } from 'yaml'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveCustomUpdatePolicy, type CustomUpdateFeed } from './custom-update-policy'

let packagedFeed: CustomUpdateFeed | null | undefined

export function readCustomUpdateFeed(): CustomUpdateFeed | null {
  if (packagedFeed === undefined) {
    try {
      const manifest = readFileSync(join(process.resourcesPath, 'app-update.yml'), 'utf8')
      packagedFeed = resolveCustomUpdatePolicy(parse(manifest))
    } catch {
      packagedFeed = null
    }
  }
  return packagedFeed
}
