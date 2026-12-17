import { loadEnvFile } from 'node:process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const repositoryRoot = fileURLToPath(new URL(import.meta.url.includes('/dist/server/') ? '../../../../' : '../../../', import.meta.url))
try { loadEnvFile(resolve(repositoryRoot, '.env')) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
export const dataDirectory = resolve(repositoryRoot, process.env.CIRCLE_DATA_DIR ?? './data')
export const providerDirectory = resolve(dataDirectory, process.env.CIRCLE_PROVIDER_DIR ?? 'config')
