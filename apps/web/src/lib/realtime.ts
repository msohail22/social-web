import { useEffect, useRef, useState } from 'react'

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline'

/** Reconnects with bounded exponential backoff; callers still refetch canonical D1-backed queries. */
export function useRealtimeSocket(path: string, onEvent: (event: unknown) => void): RealtimeStatus {
  const [status, setStatus] = useState<RealtimeStatus>('connecting')
  const handler = useRef(onEvent)

  useEffect(() => {
    handler.current = onEvent
  }, [onEvent])

  useEffect(() => {
    let stopped = false
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let socket: WebSocket | undefined

    const connect = () => {
      if (stopped) return
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting')
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
      socket = new WebSocket(`${scheme}://${window.location.host}${path}`)

      socket.onopen = () => {
        attempt = 0
        setStatus('connected')
      }

      socket.onmessage = (message) => {
        try {
          handler.current(JSON.parse(String(message.data)) as unknown)
        } catch {
          // Ignore malformed events; query refetch remains the source of truth.
        }
      }

      socket.onerror = () => socket?.close()
      socket.onclose = () => {
        if (stopped) return
        setStatus('reconnecting')
        const delay = Math.min(30_000, 500 * 2 ** Math.min(attempt, 6))
        attempt += 1
        timer = setTimeout(connect, delay)
      }
    }

    connect()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      socket?.close(1000, 'Realtime screen closed')
      setStatus('offline')
    }
  }, [path])

  return status
}
