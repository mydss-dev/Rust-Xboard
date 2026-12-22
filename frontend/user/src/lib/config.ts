import { clashClientDownloadUrl } from '@/lib/client-downloads'

export const appConfig = {
  appName: import.meta.env.VITE_APP_NAME || 'Litchi',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/',
  enableMock: import.meta.env.DEV && import.meta.env.VITE_ENABLE_MOCK === 'true',
  support: {
    telegramContactLabel: import.meta.env.VITE_SUPPORT_TELEGRAM_CONTACT_LABEL || '',
    telegramContactUrl: import.meta.env.VITE_SUPPORT_TELEGRAM_CONTACT_URL || '',
    telegramGroupLabel: import.meta.env.VITE_SUPPORT_TELEGRAM_GROUP_LABEL || '',
    telegramGroupUrl: import.meta.env.VITE_SUPPORT_TELEGRAM_GROUP_URL || '',
  },
  nodeStatus: {
    apiPath: import.meta.env.VITE_NODE_STATUS_API_PATH || '/api/v1/user/server/fetch',
    refreshIntervalMs: Number(import.meta.env.VITE_NODE_STATUS_REFRESH_INTERVAL_MS || 15000),
  },
  downloads: {
    v2rayN: {
      windows:
        import.meta.env.VITE_DOWNLOAD_V2RAYN_WINDOWS ||
        'https://github.com/2dust/v2rayN/releases/download/7.19.5/v2rayN-windows-64-desktop.zip',
      macIntel:
        import.meta.env.VITE_DOWNLOAD_V2RAYN_MAC_INTEL ||
        'https://github.com/2dust/v2rayN/releases/download/7.19.5/v2rayN-macos-64.dmg',
      macAppleSilicon:
        import.meta.env.VITE_DOWNLOAD_V2RAYN_MAC_ARM ||
        'https://github.com/2dust/v2rayN/releases/download/7.19.5/v2rayN-macos-arm64.dmg',
    },
    clash: {
      windows: clashClientDownloadUrl(import.meta.env.VITE_DOWNLOAD_CLASH_WINDOWS, 'windows'),
      macIntel: clashClientDownloadUrl(import.meta.env.VITE_DOWNLOAD_CLASH_MAC_INTEL, 'macos'),
      macAppleSilicon: clashClientDownloadUrl(import.meta.env.VITE_DOWNLOAD_CLASH_MAC_ARM, 'macos'),
    },
  },
}
