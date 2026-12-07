import { createReadStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { writePluginFileAtomically } from '../installation/plugin-atomic-file-write'

export async function readBoundedText(path: string, limit: number): Promise<string> {
  const chunks: Buffer[] = []
  let totalBytes = 0
  for await (const chunk of createReadStream(path)) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    totalBytes += bytes.byteLength
    if (totalBytes > limit) {
      throw new Error(`file exceeds its ${limit}-byte limit`)
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks, totalBytes).toString('utf8')
}

export async function writeAtomicJson(
  path: string,
  value: unknown,
  options?: { compact?: boolean }
): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const text = options?.compact
    ? `${JSON.stringify(value)}\n`
    : `${JSON.stringify(value, null, 2)}\n`
  await writePluginFileAtomically(path, text)
}
