/**
 * Test double for the host-provided primitives bundle.
 *
 * `@deepseek-ai/dsh-client-ui-primitives/client` only exists inside a running
 * DSH installation, so vitest aliases the specifier here (see
 * `vitest.config.ts`). The stubs keep the same surface the explorer uses and
 * render nothing interesting; assertions about icon artwork belong to the host
 * package, not to this repository.
 */
import type { ComponentType } from 'react'

export interface IconProps {
  readonly size?: number | undefined
  readonly className?: string | undefined
}

export type FileTypeIconProps = IconProps &
  (
    | { readonly path: string; readonly kind?: undefined }
    | { readonly kind: string; readonly path?: undefined }
  )

function stubIcon(name: string): ComponentType<IconProps> {
  const Icon = ({ size = 16, className }: IconProps) => (
    <svg width={size} height={size} className={className} data-stub-icon={name} aria-hidden="true" />
  )
  Icon.displayName = `${name}Stub`
  return Icon
}

export function classifyFileType(name: string): string {
  if (name.endsWith('.md')) return 'markdown'
  if (name.endsWith('.ts') || name.endsWith('.tsx')) return 'typescript'
  return 'other'
}

export const FileTypeIcon: ComponentType<FileTypeIconProps> = ({ size, className }) => (
  <svg width={size ?? 16} height={size ?? 16} className={className} data-stub-icon="FileTypeIcon" aria-hidden="true" />
)

export const IconFolderCloseRegular = stubIcon('IconFolderCloseRegular')
export const IconFolderOpenRegular = stubIcon('IconFolderOpenRegular')
