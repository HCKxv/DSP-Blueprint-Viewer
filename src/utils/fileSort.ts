/** 按资源管理器 / 游戏（NTFS）的顺序比较文件名 */
function gameNameKey(name: string): string {
  let key = ''
  for (let i = 0; i < name.length; i += 1) {
    const ch = name[i]
    const upper = ch.toUpperCase()
    // 只接受 1:1 的大写映射（ß → SS 这类展开在 NTFS 里按原字符比较）
    key += upper.length === 1 ? upper : ch
  }
  return key
}

export function compareFileName(a: { name: string }, b: { name: string }): number {
  const ka = gameNameKey(a.name)
  const kb = gameNameKey(b.name)
  return ka < kb ? -1 : ka > kb ? 1 : 0
}