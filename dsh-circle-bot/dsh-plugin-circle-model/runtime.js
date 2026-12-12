export function createModelRuntime(store, sync, controller, agents) {
  const select = agent => agent.model.select(store.selection(agent.session.header.cwd))
  return {
    select,
    async prepare(sessionId) {
      await sync()
      const result = await controller.resolveAgent(sessionId)
      if (result.error) throw result.error
      select(result.agent)
    },
    selectAll() {
      for (const agent of agents.list()) select(agent)
    }
  }
}
