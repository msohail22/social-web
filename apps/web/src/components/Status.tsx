import { getApiErrorMessage } from '../lib/api/client'
import { Button, Card } from './ui'

export function Loading() {
  return (
    <Card role="status" className="text-sm text-slate-500">
      Loading
    </Card>
  )
}

export function Empty({ children }: { children: string }) {
  return <Card className="text-sm text-slate-600">{children}</Card>
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null

  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-md bg-red-50 p-3 text-sm text-red-700">
      <span>{getApiErrorMessage(error)}</span>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  )
}
