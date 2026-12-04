import type { TrajectoryDetail } from './Trajectory.js'

export function modelOutputSections(text: string, tools: readonly string[]): TrajectoryDetail['sections'] {
  const names = [...new Set(tools)].join('、')
  if (!text.trim()) return [{ label: '模型输出', text: names ? `无文本正文。模型请求调用 ${names}。` : '无可见文本输出。' }]
  const sections = [{ label: '模型输出', text }]
  if (names) sections.push({ label: '模型请求调用', text: names })
  return sections
}
