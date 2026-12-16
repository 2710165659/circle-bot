import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSync } from '../sync.js'

test('web credential changes preserve read-only model settings and avoid provider reloads', async () => {
  const credentials = new Map()
  const settings = { 'llm-pi-ai': { providers: {} }, web: {}, 'web-deepseek-api': {} }
  const replacements = []
  const ctx = {
    effect: start => start(),
    settings: {
      describe: () => Object.entries(settings).map(([ns, value]) => ({ ns, value })),
      update: (ns, patch) => Object.assign(settings[ns], patch),
      replace(ns, value) {
        replacements.push(ns)
        settings[ns] = value
      },
    },
    credentials: {
      resolve: ref => credentials.get(ref),
      set: (ref, value) => credentials.set(ref, { value }),
      unset: ref => credentials.delete(ref),
    },
  }
  const profile = { apiKeyEnv: 'CIRCLE_MODEL_demo', models: [{ id: 'model', maxTokens: 128000 }] }
  const models = [{ id: 'demo', profile, apiKey: 'test-model' }]
  const web = { baseUrl: 'https://example.com/v1/', apiKey: 'test-web' }
  const sync = createSync(ctx, { refresh: () => models, webSettings: () => web })
  await Promise.all([sync(), sync()])
  assert.deepEqual(settings['llm-pi-ai'].providers['circle-demo'], profile)
  assert.throws(() => ctx.settings.update('llm-pi-ai', {}), /Circle Bot/)
  assert.throws(() => ctx.credentials.unset(profile.apiKeyEnv), /Circle Bot/)
  assert.equal(settings.web.searchProvider, 'deepseek-search-api')
  assert.equal(settings.web.fetchProvider, 'http')
  assert.equal(settings['web-deepseek-api'].searchBaseURL, 'https://example.com/v1/tools')
  assert.equal(credentials.get('CIRCLE_DEEPSEEK_API_KEY').value, web.apiKey)
  web.useFetchApi = true
  web.apiKey = 'rotated'
  await sync()
  assert.equal(settings.web.fetchProvider, 'deepseek-fetch-api')
  assert.equal(credentials.get(settings['web-deepseek-api'].fetchApiKeyEnv).value, web.apiKey)
  assert.deepEqual(replacements, ['llm-pi-ai'])
  web.apiKey = ''
  await sync()
  assert.equal(credentials.has('CIRCLE_DEEPSEEK_API_KEY'), false)
  assert.equal(settings.web.fetchProvider, 'http')
  assert.deepEqual(settings['web-deepseek-api'], {})
  assert.equal(settings.web.searchProvider, undefined)
  models.pop()
  await sync()
  assert.deepEqual(settings['llm-pi-ai'].providers, {})
  assert.equal(credentials.has(profile.apiKeyEnv), false)
})
