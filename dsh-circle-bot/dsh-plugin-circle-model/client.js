window.__ModuleLoader__.load({ id: '@local/dsh-plugin-circle-model', factory: require => {
  const { createElement: h, useState, useEffect } = require('react')
  const request = async input => {
    const send = globalThis.__DSH_TRANSPORT__?.fetch ?? globalThis.fetch.bind(globalThis)
    const response = await send('circle-model/settings', input === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || '模型设置加载失败。')
    return result
  }
  const styles = `
    .circle-model {
      --line: color-mix(in srgb, currentColor 12%, transparent);
      --muted: var(--dsw-alias-label-secondary);
      --surface: var(--dsw-alias-bg-layer-2);
      container-type: inline-size;
      color: var(--dsw-alias-label-primary);
      font-size: 14px;
      line-height: 1.5;
    }
    .circle-model :is(select, input, button) {
      box-sizing: border-box;
      min-width: 0;
      height: 34px;
      padding: 0 10px;
      border: 1px solid var(--line);
      border-radius: 9px;
      font: inherit;
      background: var(--surface);
      color: inherit;
      cursor: pointer;
    }
    .circle-model :is(select, input) { width: 100%; text-overflow: ellipsis }
    .circle-model input { cursor: text }
    .circle-model :is(button, select):enabled:hover { border-color: var(--muted) }
    .circle-model :focus-visible { outline: 2px solid var(--dsw-alias-label-primary); outline-offset: 2px }
    .circle-model button[type=submit] { padding: 0 16px; background: var(--dsw-alias-label-primary); color: var(--surface) }
    .circle-model :disabled { opacity: .45; cursor: default }
    .circle-model header { position: sticky; top: 0; z-index: 1; background: var(--surface); padding: 8px 0 14px }
    .circle-default, .circle-filter { display: flex; align-items: center; gap: 10px }
    .circle-default label { font-weight: 500; white-space: nowrap }
    .circle-default select { flex: 1; margin-right: auto; max-width: 60% }
    .circle-default button { flex: none }
    .circle-filter { margin: 6px 0 16px }
    .circle-filter input { background: color-mix(in srgb, currentColor 5%, transparent); border-color: transparent }
    .circle-filter select { width: auto; flex: none }
    .circle-row { display: grid; align-items: center; grid-template-columns: minmax(0, 1fr) 43%; gap: 16px; padding: 12px 0; border-top: 1px solid var(--line) }
    .circle-row :is(label, span) { overflow-wrap: anywhere }
    .circle-row select.inherited { color: var(--muted) }
    .circle-row option { color: var(--dsw-alias-label-primary) }
    .circle-model p { color: var(--muted); text-align: center; padding: 32px 0; margin: 0 }
    .circle-model [role=alert], .circle-model [aria-invalid=true] { color: var(--dsw-alias-error-primary, #cf4444) }
    .circle-model [role=alert] { margin-top: 10px; overflow-wrap: anywhere }
    @container (max-width: 440px) {
      .circle-row { grid-template-columns: minmax(0, 1fr); gap: 6px }
      .circle-default { flex-wrap: wrap; gap: 8px }
      .circle-default select { order: 1; flex-basis: 100%; max-width: none }
      .circle-default label { margin-right: auto }
      .circle-model :is(select, input) { height: 38px }
    }
  `
  function ModelSettings({ useWorkspaces }) {
    const workspaces = useWorkspaces(state => state.items)
    const [data, setData] = useState()
    const [defaultModel, setDefault] = useState('')
    const [assignments, setAssignments] = useState(new Map())
    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState('all')
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [attempt, setAttempt] = useState(0)

    function accept(value) {
      setData(value)
      setDefault(value.defaultModel)
      setAssignments(new Map(value.overrides.map(item => [item.workspaceId, item.modelId])))
      setError('')
    }
    useEffect(() => {
      let active = true
      request().then(value => {
        if (active) accept(value)
      }).catch(error => {
        if (active) setError(error.message)
      })
      return () => { active = false }
    }, [attempt])

    function assign(id, value) {
      const next = new Map(assignments)
      if (value) next.set(id, value)
      else next.delete(id)
      setAssignments(next)
      setError('')
    }
    async function submit(event) {
      event.preventDefault()
      setBusy(true)
      setError('')
      try {
        const overrides = Array.from(assignments, ([workspaceId, modelId]) => ({ workspaceId, modelId }))
        accept(await request({ defaultModel, overrides }))
      } catch (error) {
        setError(error.message)
      } finally {
        setBusy(false)
      }
    }
    if (!data) return error ? h('div', { role: 'alert' }, error, h('button', { onClick: () => {
      setError('')
      setAttempt(attempt + 1)
    } }, '重新加载')) : '正在加载…'
    if (!data.models.length) return h('p', null, '暂无可用模型，请先在 Circle Bot 管理端添加模型。')

    const models = new Map(data.models.map(model => [model.id, model]))
    const titles = new Map(workspaces.map(item => [item.workspaceId, item.title]))
    const rows = new Map(data.workspaces.map(item => [item.workspaceId, titles.get(item.workspaceId) ?? item.name]))
    const inherited = new Map(data.workspaces.map(item => [item.workspaceId, item.circleModel]))
    const changed = defaultModel !== data.defaultModel || assignments.size !== data.overrides.length ||
      data.overrides.some(item => assignments.get(item.workspaceId) !== item.modelId)
    const invalid = Array.from(assignments.keys()).filter(id => !rows.has(id) || !models.has(assignments.get(id)))
    const term = query.trim().toLowerCase()
    const visible = Array.from(rows).filter(([id, title]) => {
      if (filter === 'assigned' && !assignments.has(id)) return false
      if (filter === 'default' && assignments.has(id)) return false
      return title.toLowerCase().includes(term) || id.toLowerCase().includes(term)
    })
    function selectModel(id, value, change, workspaceId) {
      const missing = value && !models.has(value)
      const fallback = workspaceId && models.get(defaultModel || inherited.get(workspaceId))?.name
      const label = workspaceId && defaultModel ? '跟随默认' : '跟随 Circle Bot'
      return h('select', {
        id, value, disabled: busy, className: !value ? 'inherited' : undefined,
        'aria-invalid': !!missing, onChange: event => change(event.target.value),
        title: models.get(value)?.name ?? fallback ?? label,
      },
      h('option', { value: '' }, fallback ? `${label} · ${fallback}` : label),
      missing && h('option', { value, disabled: true }, '模型已删除，请重新选择'),
      data.models.map(model => h('option', { key: model.id, value: model.id }, `${model.name} · ${model.protocol}`)))
    }
    return h('form', { className: 'circle-model', onSubmit: submit, 'aria-label': '模型分配', 'aria-busy': busy },
      h('style', null, styles),
      h('header', null,
        h('div', { className: 'circle-default' },
          h('label', { htmlFor: 'circle-default-model' }, '默认模型'),
          selectModel('circle-default-model', defaultModel, setDefault),
          changed && h('button', { type: 'button', disabled: busy, onClick: () => accept(data) }, '撤销'),
          h('button', { type: 'submit', disabled: busy || !changed || (!!defaultModel && !models.has(defaultModel)) || invalid.length > 0 }, busy ? '保存中…' : '保存')),
        error && h('div', { role: 'alert' }, error),
        invalid.length > 0 && h('div', { role: 'alert' }, '部分工作区或模型已删除，请重新分配或移除失效项。')),
      invalid.filter(id => !rows.has(id)).map(id => h('div', { key: id, className: 'circle-row' },
        h('span', null, `已移除的工作区 · ${id}`),
        h('button', { type: 'button', disabled: busy, onClick: () => assign(id, '') }, '移除分配'))),
      rows.size > 0 && h('div', { className: 'circle-filter' },
        h('input', { type: 'search', value: query, placeholder: '搜索名称、备注或 ID', 'aria-label': '搜索工作区', onChange: event => setQuery(event.target.value) }),
        h('select', { value: filter, 'aria-label': '筛选分配方式', onChange: event => setFilter(event.target.value) },
          h('option', { value: 'all' }, `全部工作区 (${rows.size})`),
          h('option', { value: 'assigned' }, '单独分配'),
          h('option', { value: 'default' }, '跟随默认'))),
      visible.map(([id, title]) => h('div', { key: id, className: 'circle-row' },
        h('label', { htmlFor: `circle-model-${id}` }, title),
        selectModel(`circle-model-${id}`, assignments.get(id) ?? '', value => assign(id, value), id))),
      !visible.length && h('p', null, rows.size ? '没有匹配的工作区' : '暂无工作区'))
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

