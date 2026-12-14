/**
 * Ambient types for the host-provided primitives bundle.
 *
 * `@deepseek-ai/dsh-client-ui-primitives/client` is resolved at runtime by the
 * DSH client module loader (the same way the native files sidebar and
 * dsh-better-sidebar consume it), so it is never bundled into `lib/client.js`.
 * The package ships from the DSH installation rather than from this repo, hence
 * this local declaration instead of a dependency.
 */
declare module '@deepseek-ai/dsh-client-ui-primitives/client' {
  import type { ComponentType } from 'react'

  /** Shared props for every product icon component. */
  export interface IconProps {
    /** Rendered height in CSS px. */
    readonly size?: number | undefined
    /** Extra class for layout placement; color rides currentColor. */
    readonly className?: string | undefined
  }

  /** Props for {@link FileTypeIcon}: classify a path, or pass a resolved kind. */
  export type FileTypeIconProps = IconProps &
    (
      | { readonly path: string; readonly kind?: undefined }
      | { readonly kind: string; readonly path?: undefined }
    )

  /** Category glyph (code subtypes, office, media, markdown, pdf, …). */
  export const FileTypeIcon: ComponentType<FileTypeIconProps>

  /** Resolve a file name to its category or code-file subtype. */
  export function classifyFileType(name: string): string

  /** Closed folder glyph. */
  export const IconFolderCloseRegular: ComponentType<IconProps>

  /** Open folder glyph. */
  export const IconFolderOpenRegular: ComponentType<IconProps>
}
