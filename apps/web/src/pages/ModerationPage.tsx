import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '../components/PageHeader'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { Button, Card } from '../components/ui'
import { api } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'

export function ModerationPage() {
  const query = useQuery({ queryKey: ['social', 'reports'], queryFn: api.reports, retry: false })
  const resolve = useSocialMutation(({ id, action }: { id: string; action: 'hide' | 'dismiss' }) =>
    api.resolveReport(id, action),
  )

  return (
    <section>
      <PageHeader title="Moderation" description="Review reports for posts, comments and profiles." />
      <div className="grid max-w-3xl gap-3">
        {query.isLoading ? <Loading /> : null}
        <ErrorNote error={query.error ?? resolve.error} onRetry={() => void query.refetch()} />
        {query.data?.reports.length === 0 ? <Empty>No open reports.</Empty> : null}
        {query.data?.reports.map((report) => (
          <Card key={report.id} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold uppercase text-slate-600">{report.targetType}</span>
              <span className="text-xs text-slate-500">{timeAgo(report.createdAt)}</span>
            </div>
            <p className="text-sm font-semibold">{report.author ? `@${report.author}` : 'Unavailable account'}</p>
            <p className="break-words text-sm">{report.content}</p>
            <p className="text-sm text-slate-500">Reason: {report.reason}</p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ id: report.id, action: 'hide' })}
              >
                Hide {report.targetType}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ id: report.id, action: 'dismiss' })}
              >
                Dismiss
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </section>
  )
}
