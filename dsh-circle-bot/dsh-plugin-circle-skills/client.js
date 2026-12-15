window.__ModuleLoader__.load({ id: '@local/dsh-plugin-circle-skills', factory: require => {
  const { createElement: h, useState, useEffect } = require('react')
  function Catalog({ useWorkspaces }) {
    const titles = new Map(useWorkspaces(state => state.items).map(item => [item.workspaceId, item.title]))
    const [workspace, select] = useState('')
    const [workspaces, setWorkspaces] = useState([])
    const [skills, setSkills] = useState()
    const [error, setError] = useState('')
    useEffect(() => {
      let active = true
      const transport = globalThis.__DSH_TRANSPORT__ ?? globalThis
      setSkills(undefined)
      setError('')
      transport.fetch(`circle-skills/catalog?workspace=${encodeURIComponent(workspace)}`).then(async response => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        if (active) {
          setSkills(data.skills)
          setWorkspaces(data.workspaces)
        }
      }).catch(cause => { if (active) setError(cause.message) })
      return () => { active = false }
    }, [workspace])
    return h('div', { style: { display: 'grid', gap: 16 } },
      h('select', { 'aria-label': '工作区', value: workspace, onChange: event => select(event.target.value), style: { padding: 10, borderRadius: 8, color: 'inherit', background: 'var(--dsw-alias-bg-layer-2)' } },
        h('option', { value: '' }, '全局 Skill'),
        ...workspaces.map(item => h('option', { key: item.id, value: item.id }, titles.get(item.id) ?? item.name))),
      error ? h('p', { role: 'alert' }, error) : !skills ? '正在读取…' : !skills.length ? '暂无 Skill' :
        skills.map(skill => h('section', { key: skill.name, style: { overflowWrap: 'anywhere', lineHeight: 1.7 } },
          h('strong', null, skill.name),
          workspace && h('small', { style: { marginLeft: 12 } }, skill.workspace ? '工作区' : '全局'),
          h('p', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } }, skill.description))))
  }
  return { inject: ['slots'], apply(ctx) {
    ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'circle-skills', order: 11, label: () => 'Skill' }, Catalog))
  } }
} })
