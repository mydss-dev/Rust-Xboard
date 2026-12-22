/// <reference types="vite/client" />
interface Window {
  __XBOARD_SECURE_PATH__?: string
  XBOARD_ADMIN_CONFIG?: {
    apiOrigin?: string
    securePath?: string
    name?: string
    subtitle?: string
    logo?: string
    favicon?: string
  }
}
