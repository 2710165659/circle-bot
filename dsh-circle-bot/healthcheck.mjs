import { readFileSync } from 'node:fs'

const token = readFileSync('/data/config/dsh-token', 'utf8').trim()
const response = await fetch('http://127.0.0.1:47999/favicon.svg', { headers: { Authorization: `Bearer ${token}` } })
process.exitCode = response.ok ? 0 : 1
