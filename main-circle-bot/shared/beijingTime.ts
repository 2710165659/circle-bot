export const beijingOffsetMs = 8 * 3_600_000
export const beijingOffset = '+08:00'

export function beijingTime(timestamp = Date.now()) {
  return new Date(timestamp + beijingOffsetMs).toISOString().replace(/(?:\.000)?Z$/, beijingOffset)
}
