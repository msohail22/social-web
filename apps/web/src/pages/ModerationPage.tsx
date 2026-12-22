import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '../components/PageHeader'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { Button, Card } from '../components/ui'
import { api } from '../lib/api/social.service'
import { useSocialMutation } from '../lib/social.hooks'

export function ModerationPage() {
  const query = useQuery({ queryKey: ['social', 'reports'], queryFn: api.reports, retry: false })
  const resolve = useSocialMutation(({ id, action }: { id: string; action: 'hide' | 'dismiss' }) =>
    api.resolveReport(id, action),
  )

  return (
    <section>
      <PageHeader title="Moderation" description="Open reports." />
      <div className="grid max-w-3xl gap-3">
        {query.isLoading ? <Loading /> : null}
        <ErrorNote error={query.error ?? resolve.error} />
        {query.data?.reports.length === 0 ? <Empty>No open reports.</Empty> : null}
        {query.data?.reports.map((report) => (
          <Card key={report.id} className="space-y-2">
            <p className="text-sm font-semibold">@{report.author}</p>
            <p className="break-words text-sm">{report.content}</p>
            <p className="text-sm text-slate-500">Reason: {report.reason}</p>
            <div className="flex gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={resolve.isPending}
                onClick={() => resolve.mutate({ id: report.id, action: 'hide' })}
              >
                Hide post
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
