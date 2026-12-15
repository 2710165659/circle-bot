window.__ModuleLoader__.load({ id: '@local/dsh-plugin-circle-model', factory: require => {
  const { createElement: h, useState, useEffect } = require('react')
  const request = async input => {
    const send = globalThis.__DSH_TRANSPORT__?.fetch ?? globalThis.fetch.bind(globalThis)
    const response = await send('circle-model/settings', input === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '模型设置加载失败。')
    return result
  }
  function ModelSettings() {
    const [data, setData] = useState()
    const [saved, setSaved] = useState('')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const accept = value => { setData(value); setSaved(JSON.stringify({ defaultModel: value.defaultModel, overrides: value.overrides })) }
    useEffect(() => { let active = true; request().then(value => { if (active) accept(value) }).catch(error => { if (active) setError(error.message) }); return () => { active = false } }, [])
    const update = (index, field, value) => setData(current => ({ ...current, overrides: current.overrides.map((item, position) => position === index ? { ...item, [field]: value } : item) }))
    const select = (value, onChange, id, inherit = false) => h('select', { id, name: id, value, required: true, onChange: event => onChange(event.target.value) }, h('option', { value: '' }, inherit ? '选择模型' : '请选择默认模型'), ...data.models.map(model => h('option', { key: model.id, value: model.id }, `${model.name} · ${model.protocol}`)), ...(value && !data.models.some(model => model.id === value) ? [h('option', { key: 'missing', value, disabled: true }, '原模型已删除，请重新选择')] : []))
    const field = (label, id, control) => h('div', { className: 'circle-model-field' }, h('label', { htmlFor: id }, label), control)
    const submit = async event => {
      event.preventDefault()
      setBusy(true)
      setError('')
      try { accept(await request({ defaultModel: data.defaultModel, overrides: data.overrides })) } catch (error) { setError(error.message) } finally { setBusy(false) }
    }
    return h('div', { className: 'circle-model' },
      h('style', null, `.circle-model{display:grid;gap:24px;padding:4px 0;color:var(--dsw-alias-label-primary);font:inherit}.circle-model form{display:grid;gap:24px}.circle-model p{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.7}.circle-model-field{display:grid;gap:8px;min-width:0}.circle-model label,.circle-model legend{font-size:14px}.circle-model select,.circle-model input{box-sizing:border-box;width:100%;min-height:42px;padding:9px 12px;border:1px solid var(--dsw-alias-border-main,#888);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:inherit;font:inherit}.circle-model button{min-height:40px;padding:8px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-main,#888);background:var(--dsw-alias-bg-layer-2);color:inherit;cursor:pointer;font:inherit}.circle-model button:disabled{opacity:.5;cursor:default}.circle-model button[type=submit]{background:var(--dsw-alias-label-primary,#171717);color:var(--dsw-alias-bg-layer-2,#fff)}.circle-model fieldset{min-width:0;margin:0;padding:16px;display:grid;gap:16px;border:1px solid var(--dsw-alias-border-main,#888);border-radius:12px}.circle-model-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.circle-model-actions{display:flex;gap:10px;justify-content:flex-end}.circle-model-error{color:var(--dsw-alias-error-primary,#ba2828)}.circle-model :focus-visible{outline:2px solid currentColor;outline-offset:3px}@media(max-width:520px){.circle-model-grid{grid-template-columns:1fr}}`),
      error && h('div', { role: 'alert', className: 'circle-model-error' }, error),
      !data ? h('button', { type: 'button', onClick: () => { setError(''); request().then(accept).catch(error => setError(error.message)) } }, error ? '重新加载' : '正在加载…') :
        h('form', { onSubmit: submit, 'aria-label': '模型分配', 'aria-busy': busy },
          h('p', null, '自动同步 Circle Bot 管理端已保存的模型。工作区未单独配置时使用默认模型。'),
          field('默认模型', 'circle-default-model', select(data.defaultModel, value => setData({ ...data, defaultModel: value }), 'circle-default-model')),
          data.models.length === 0 && h('p', null, '暂无可用模型，请先到 Circle Bot 管理端添加。'),
          ...data.overrides.map((item, index) => h('fieldset', { key: index },
            h('legend', null, `工作区 ${index + 1}`),
            field('生效工作区', `circle-workspace-${index}`, h('select', { id: `circle-workspace-${index}`, value: item.workspaceId, required: true, onChange: event => update(index, 'workspaceId', event.target.value) },
              h('option', { value: '' }, '选择工作区'),
              ...data.workspaces.map(workspace => h('option', { key: workspace.workspaceId, value: workspace.workspaceId }, workspace.name)),
              ...(item.workspaceId && !data.workspaces.some(workspace => workspace.workspaceId === item.workspaceId) ? [h('option', { value: item.workspaceId, disabled: true }, '工作区已移除，请重新选择')] : []))),
            field('使用模型', `circle-model-${index}`, select(item.modelId, value => update(index, 'modelId', value), `circle-model-${index}`, true)),
            h('div', { className: 'circle-model-actions' }, h('button', { type: 'button', onClick: () => setData({ ...data, overrides: data.overrides.filter((_, position) => position !== index) }) }, '移除覆盖')))),
          h('div', { className: 'circle-model-actions' },
            h('button', { type: 'button', disabled: busy, onClick: () => setData({ ...data, overrides: [...data.overrides, { workspaceId: '', modelId: '' }] }) }, '添加工作区覆盖'),
            h('button', { type: 'submit', disabled: busy || saved === JSON.stringify({ defaultModel: data.defaultModel, overrides: data.overrides }) }, busy ? '保存中…' : '保存'))))
  }
  return { inject: ['slots'], apply(ctx) {
    ctx.effect(() => {
      let active
      let unsubscribe
      const bind = key => {
        if (key !== 'settings.section') return
        const section = ctx.slots.entries(key).find(entry => entry.options.id === 'models')
        if (active === section) return
        active = section
        unsubscribe?.()
        const store = section?.inject?.().controller.store
        if (!store) return
        const lock = () => {
          if (store.getSnapshot().writable) store.update(state => { state.writable = false })
        }
        lock()
        unsubscribe = store.subscribe(lock)
      }
      const off = ctx.on('slots/changed', bind)
      bind('settings.section')
      return () => { off(); unsubscribe?.() }
    })
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'circle-model', order: 12, label: () => '工作区分配' }, ModelSettings))
  } }
} })

