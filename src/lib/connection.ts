// 不向摘要暴露用户信息、路径、查询串或无法解析的原始输入。
export function connectionLabel(raw: string | null | undefined, fallback: string): string {
  if (!raw?.trim()) return fallback
  try {
    const url = new URL(raw.trim())
    if (/^sqlite(\+\w+)?:$/.test(url.protocol)) return 'SQLite 本地文件'
    if (/^(postgres(ql)?|mysql|mariadb)(\+\w+)?:$/.test(url.protocol) && url.hostname && !url.hostname.includes('%')) {
      return url.protocol + '//' + url.host
    }
  } catch { /* 不能回显输入 */ }
  return '地址已隐藏'
}
