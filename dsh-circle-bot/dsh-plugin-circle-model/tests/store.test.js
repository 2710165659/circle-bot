import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModelStore } from '../store.js'

test('models sync without exposing secrets, persist routes and distinguish identical group/private targets', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-model-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  await mkdir(join(directory, 'config'))
  const file = join(directory, 'config', 'ai.json')
  await writeFile(file, JSON.stringify([{ id: 'a', model: 'model-a', apiKey: 'secret', protocol: 'deepseek' }, { id: 'b', model: 'model-b', apiKey: 'secret', protocol: 'openai-responses' }]))
  const store = new ModelStore(directory, directory)
  await store.load()
  store.workspaces = ['group', 'private'].map(kind => ({ workspaceId: kind, path: join(directory, 'chat', `${kind}-123-same-target`), name: kind }))
  await store.save({ defaultModel: 'a', overrides: [{ workspaceId: 'private', modelId: 'b' }] })
  assert.equal(store.selection(join(directory, 'chat', 'group-123-same-target')).model, 'model-a')
  assert.equal(store.selection(join(directory, 'chat', 'private-123-same-target')).model, 'model-b')
  assert.equal(store.selection(join(directory, 'chat', 'private-456-same-target')).model, 'model-a')
  assert.equal(store.selection(join(directory, 'other', 'private-123-same-target')).model, 'model-a')
  assert.equal(JSON.stringify(store.snapshot()).includes('secret'), false)
  const restored = new ModelStore(directory, directory)
  await restored.load()
  restored.workspaces = store.workspaces
  assert.equal(restored.selection(join(directory, 'chat', 'private-123-same-target')).model, 'model-b')
  await assert.rejects(store.save({ defaultModel: 'missing', overrides: [] }), /默认模型/)
  await assert.rejects(store.save({ defaultModel: 'a', overrides: [store.settings.overrides[0], store.settings.overrides[0]] }), /只能/)
  await writeFile(file, JSON.stringify([{ id: 'a', model: 'updated', apiKey: 'changed' }]))
  await restored.refresh()
  assert.equal(restored.selection().model, 'updated')
  assert.throws(() => restored.selection(join(directory, 'chat', 'private-123-same-target')), /default model/)
})

test('new management installations can start without any saved models', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'circle-empty-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new ModelStore(directory, directory)
  await store.load()
  assert.deepEqual(store.snapshot().models, [])
})
