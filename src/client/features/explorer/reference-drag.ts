/**
 * Format a workspace path as a DSH composer `@` reference token or relative path.
 * Quotes paths containing whitespace or double quotes so the token remains unambiguous.
 */
export function formatRelativePath(filePath: string, workspaceRoot?: string): string {
  if (workspaceRoot) {
    const cleanRoot = workspaceRoot.replace(/[/\\]+$/, '')
    if (
      cleanRoot !== '' &&
      (filePath === cleanRoot || filePath.startsWith(`${cleanRoot}/`) || filePath.startsWith(`${cleanRoot}\\`))
    ) {
      const trimmed = filePath.slice(cleanRoot.length).replace(/^[/\\]+/, '')
      if (trimmed !== '') return trimmed
    }
  }
  return filePath
}

export function formatAtReference(filePath: string, workspaceRoot?: string): string {
  const display = formatRelativePath(filePath, workspaceRoot)
  if (/[\s"]/.test(display)) {
    const escaped = display.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    return `@"${escaped}"`
  }
  return `@${display}`
}

export function formatBatchReferences(paths: readonly string[], workspaceRoot?: string): string {
  return paths.map((p) => formatAtReference(p, workspaceRoot)).join(' ')
}

export function applyReferenceDragData(
  dataTransfer: Pick<DataTransfer, 'setData' | 'effectAllowed'>,
  paths: readonly string[],
  workspaceRoot?: string,
): void {
  const text = formatBatchReferences(paths, workspaceRoot)
  dataTransfer.effectAllowed = 'copy'
  dataTransfer.setData('text/plain', text)
  dataTransfer.setData('application/x-dsh-file-references', JSON.stringify(paths))
}
