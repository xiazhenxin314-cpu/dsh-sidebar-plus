const STYLE_ID = 'dsh-sidebar-plus-header-toggle-order'

/**
 * Zero-coupling CSS rule moving dsh-better-sidebar's bottom workbench toggle
 * button after "More actions", directly next to DSH's right-sidebar toggle.
 */
const HEADER_TOGGLE_CSS = `
[data-slot="conversation.session.header.utilities"] [data-dsh-bottom-toggle] {
  order: 1;
}
`

let mountCount = 0

export function mountHeaderToggleGrouping(): () => void {
  if (typeof document === 'undefined') return () => {}
  mountCount += 1
  let el = document.getElementById(STYLE_ID)
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    el.textContent = HEADER_TOGGLE_CSS
    document.head.appendChild(el)
  }
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    mountCount = Math.max(0, mountCount - 1)
    if (mountCount === 0) {
      document.getElementById(STYLE_ID)?.remove()
    }
  }
}
