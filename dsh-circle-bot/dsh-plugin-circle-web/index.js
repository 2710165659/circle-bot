import { PROTECTED_PLUGINS } from '@deepseek-ai/dsh-official-bundles'

const circlePlugins = [
  '@local/dsh-plugin-circle-api',
  '@local/dsh-plugin-mcp-server',
  '@local/dsh-plugin-circle-web',
  '@local/dsh-plugin-circle-model',
  '@local/dsh-plugin-circle-skills',
]

export function apply(ctx) {
  ctx.effect(() => {
    const added = circlePlugins.filter(name => !PROTECTED_PLUGINS.has(name))
    for (const name of added) PROTECTED_PLUGINS.add(name)
    return () => {
      for (const name of added) PROTECTED_PLUGINS.delete(name)
    }
  })
}
