window.__ModuleLoader__.load({ id: '@local/dsh-plugin-circle-web', factory: () => ({
  inject: ['workspaces'],
  apply(ctx) {
    ctx.effect(() => {
      const { list } = ctx.workspaces
      const originals = new WeakMap()
      const controller = new AbortController()
      let remarks = {}
      let loading = false
      function render() {
        for (const item of list.getSnapshot().items) {
          const original = originals.get(item) ?? item
          const remark = remarks[item.workspaceId]
          const title = remark ? `（${remark}）${original.title}` : original.title
          if (title === item.title) continue
          const view = { ...original, title }
          originals.set(view, original)
          list.upsertView(view)
        }
      }
      async function refresh() {
        if (loading || document.hidden) return
        loading = true
        try {
          const transport = globalThis.__DSH_TRANSPORT__ ?? globalThis
          const response = await transport.fetch('circle-web/workspace-remarks', { signal: controller.signal })
          if (response.status === 401) {
            window.location.replace('/')
            return
          }
          if (!response.ok) return
          remarks = await response.json()
          if (!controller.signal.aborted) render()
        } catch (error) {
          if (!controller.signal.aborted) console.warn('工作区备注加载失败', error)
        } finally {
          loading = false
        }
      }
      const rename = ctx.workspaces.rename
      ctx.workspaces.rename = function (id, title) {
        const prefix = remarks[id] && `（${remarks[id]}）`
        return rename.call(this, id, prefix && title.startsWith(prefix) ? title.slice(prefix.length) : title)
      }
      const unsubscribe = list.subscribe(render)
      const timer = setInterval(refresh, 10000)
      window.addEventListener('storage', event => {
        if (event.key === 'management-token' && !event.newValue) window.location.replace('/')
      }, { signal: controller.signal })
      window.addEventListener('focus', refresh)
      void refresh()
      return () => {
        controller.abort()
        clearInterval(timer)
        window.removeEventListener('focus', refresh)
        unsubscribe()
        ctx.workspaces.rename = rename
        remarks = {}
        render()
      }
    })
  },
}) })
