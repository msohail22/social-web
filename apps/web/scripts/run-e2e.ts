import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const apiData = resolve(import.meta.dir, '../../api/.wrangler/e2e-data')
const runtime = resolve(import.meta.dir, '../.playwright-runtime')
rmSync(apiData, { recursive: true, force: true })
mkdirSync(runtime, { recursive: true })

const result = spawnSync('bunx', ['playwright', 'test'], {
  cwd: resolve(import.meta.dir, '..'),
  stdio: 'inherit',
  env: { ...process.env, XDG_CONFIG_HOME: runtime },
  shell: process.platform === 'win32',
})

rmSync(apiData, { recursive: true, force: true })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
