/**
 * `bun run verify` entry point.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const result = spawnSync(process.execPath, [join(import.meta.dir, 'tests', 'folders.test.ts')], {
  stdio: 'inherit',
})
process.exit(result.status ?? 1)
