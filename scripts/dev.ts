import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dir, '..')
const services = [
  { name: 'api', cwd: resolve(root, 'apps/api') },
  { name: 'web', cwd: resolve(root, 'apps/web') },
]

const children: ReturnType<typeof spawn>[] = []
let stopping = false

function stop(exitCode: number) {
  if (stopping) return
  stopping = true
  process.exitCode = exitCode
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }
}

for (const { name, cwd } of services) {
  console.log(`[dev] starting ${name}`)
  const child = spawn(process.execPath, ['run', 'dev'], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
  })

  child.on('error', (error) => {
    console.error(`[dev] ${name} failed to start: ${error.message}`)
    stop(1)
  })

  child.on('exit', (code, signal) => {
    if (stopping) return
    if (signal) console.error(`[dev] ${name} stopped after ${signal}`)
    else if (code !== 0) console.error(`[dev] ${name} exited with code ${code}`)
    stop(code ?? 1)
  })

  children.push(child)
}

process.on('SIGINT', () => stop(130))
process.on('SIGTERM', () => stop(143))
