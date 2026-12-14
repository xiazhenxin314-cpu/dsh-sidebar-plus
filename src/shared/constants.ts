export const PACKAGE_NAME = '@xiaoxia/dsh-sidebar-plus'

export const ROOT_PLUGIN_ID = 'sidebar-plus'
export const TERMINAL_PLUGIN_ID = 'sidebar-plus-terminal'
export const EXPLORER_PLUGIN_ID = 'sidebar-plus-explorer'

export const API_PREFIX = '/sidebar-plus/api'
export const API_STATUS_PATH = `${API_PREFIX}/status`
export const API_EVENTS_PATH = `${API_PREFIX}/events`

export const API_EXPLORER_PREFIX = `${API_PREFIX}/explorer`
export const API_EXPLORER_LIST_PATH = `${API_EXPLORER_PREFIX}/list`
export const API_EXPLORER_MKDIR_PATH = `${API_EXPLORER_PREFIX}/mkdir`
export const API_EXPLORER_CREATE_FILE_PATH = `${API_EXPLORER_PREFIX}/create-file`
export const API_EXPLORER_UPLOAD_PATH = `${API_EXPLORER_PREFIX}/upload`
export const API_EXPLORER_RENAME_PATH = `${API_EXPLORER_PREFIX}/rename`
export const API_EXPLORER_DELETE_PATH = `${API_EXPLORER_PREFIX}/delete`
export const API_EXPLORER_DOWNLOAD_PATH = `${API_EXPLORER_PREFIX}/download`
export const API_EXPLORER_DOWNLOAD_ZIP_PATH = `${API_EXPLORER_PREFIX}/download-zip`

export const TERMINAL_EXTENSION_ID = '@xiaoxia/dsh-sidebar-plus/terminal'
export const EXPLORER_TAB_ID = '@xiaoxia/dsh-sidebar-plus/explorer'
export const NATIVE_FILES_KIND = 'files'
export const EXPLORER_TAB_KIND = 'sidebar-plus-explorer'

export const MAX_JSON_BODY_BYTES = 16 * 1024 * 1024
export const MAX_LIST_ENTRIES = 2000
export const STAT_CONCURRENCY = 24
export const MAX_UPLOAD_FILES = 200
export const MAX_SINGLE_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_DELETE_BATCH = 200
export const MAX_ZIP_ENTRIES = 2000
export const MAX_ZIP_BYTES = 100 * 1024 * 1024
export const MAX_ZIP_DEPTH = 32
