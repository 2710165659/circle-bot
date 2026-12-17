import { readFile } from 'node:fs/promises'
import { aiProviders } from '../../shared/AIProviders.js'

export async function loadWebAssets() {
  const providerNames = [...new Set(aiProviders.map(provider => provider.icon))]
  const files = [
    { route: '/', file: 'index.html', type: 'text/html; charset=utf-8' },
    { route: '/logo.svg', file: 'logo.svg', type: 'image/svg+xml' },
    { route: '/assets/console.css', file: 'assets/console.css', type: 'text/css; charset=utf-8' },
    { route: '/assets/console.js', file: 'assets/console.js', type: 'text/javascript; charset=utf-8' },
    ...providerNames.map(name => {
      const file = `assets/providers/${name}.png`
      return { route: `/${file}`, file, type: 'image/png' }
    }),
  ]
  const assets = await Promise.all(files.map(async ({ route, file, type }) => {
    const content = await readFile(new URL(`../../web/${file}`, import.meta.url))
    return [route, { content, type }] as const
  }))
  return new Map(assets)
}
