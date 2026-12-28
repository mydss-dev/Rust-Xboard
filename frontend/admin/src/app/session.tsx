import type { CaptchaRequestFields } from '@/lib/captcha'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, connection, XboardApi, type Connection } from '@/api/client'
import { configuredConnection, configurationError } from '@/app/runtime-config'
const SESSION = 'xboard-admin:session:v1'
function initialConfig(): Connection {
  return configuredConnection(window.XBOARD_ADMIN_CONFIG, window.location.origin)
}
type State = 'signed-out' | 'checking' | 'ready' | 'error'
interface Session {
  api: XboardApi
  config: Connection
  state: State
  error: string
  profile: { email: string } | null
  connect: (email: string, password: string, captcha?: CaptchaRequestFields) => Promise<void>
  completeTwoFactor: (challenge: string, code: string) => Promise<void>
  logout: () => void
  retry: () => void
  acceptSecurePath: (path: string) => void
}
const Context = createContext<Session | null>(null)
export function SessionProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const [config, setConfig] = useState(initialConfig)
  const [token, setToken] = useState(() => sessionStorage.getItem(SESSION) ?? '')
  const [state, setState] = useState<State>(token ? 'checking' : 'signed-out')
  const [error, setError] = useState('')
  const [profile, setProfile] = useState<{ email: string } | null>(null)
  const [connectionRevision, setConnectionRevision] = useState(0)
  const currentApi = useRef<XboardApi | null>(null)
  const logout = () => {
    currentApi.current = null
    sessionStorage.removeItem(SESSION)
    setToken('')
    setState('signed-out')
    setProfile(null)
    cache.clear()
  }
  const api = useMemo(
    () => {
      const client = new XboardApi(config, token, fetch, () => {
        if (currentApi.current === client && sessionStorage.getItem(SESSION) === token) logout()
      })
      return client
    },
    // A verified secure-path edit retargets this client in place to retain open drafts.
    // Origin changes, login and an explicit retry create a new authenticated client.
    [config.apiOrigin, token, connectionRevision],
  )
  useLayoutEffect(() => {
    currentApi.current = api
    return () => {
      if (currentApi.current === api) currentApi.current = null
    }
  }, [api])
  useEffect(() => {
    if (!token) return
    const invalid = configurationError(config)
    if (invalid) {
      setError(invalid)
      setState('error')
      return
    }
    let active = true
    setState('checking')
    api
      .authorize()
      .then((profile) => {
        if (active && currentApi.current === api) {
          setProfile(profile)
          setState('ready')
        }
      })
      .catch((e) => {
        if (active && currentApi.current === api) {
          setError(e.message)
          if (e instanceof ApiError && [401, 403].includes(e.status)) logout()
          else setState('error')
        }
      })
    return () => {
      active = false
    }
  }, [api])
  async function connect(email: string, password: string, captcha?: CaptchaRequestFields) {
    const next = connection(config)
    const nextToken = await new XboardApi(next).login(email, password, captcha)
    acceptSession(next, nextToken)
  }
  async function completeTwoFactor(challenge: string, code: string) {
    const next = connection(config)
    const nextToken = await new XboardApi(next).loginTwoFactor(challenge, code)
    acceptSession(next, nextToken)
  }
  function acceptSession(next: Connection, nextToken: string) {
    currentApi.current = null
    cache.clear()
    sessionStorage.setItem(SESSION, nextToken)
    setConfig(next)
    setToken(nextToken)
    setConnectionRevision((revision) => revision + 1)
    setError('')
  }
  return (
    <Context.Provider
      value={{
        api,
        config,
        state,
        error,
        profile,
        connect,
        completeTwoFactor,
        logout,
        retry: () => {
          currentApi.current = null
          setConnectionRevision((revision) => revision + 1)
        },
        acceptSecurePath: (path) => {
          const next = connection({ ...config, securePath: path })
          const current = window.__XBOARD_SECURE_PATH__
          if (current && current !== next.securePath) {
            const { pathname, search, hash } = window.location
            window.location.replace(
              '/' + next.securePath + pathname.slice(current.length + 1) + search + hash,
            )
            return
          }
          api.config = next
          setConfig(next)
        },
      }}
    >
      {children}
    </Context.Provider>
  )
}
export function useSession() {
  const value = useContext(Context)
  if (!value) throw Error('SessionProvider required')
  return value
}
