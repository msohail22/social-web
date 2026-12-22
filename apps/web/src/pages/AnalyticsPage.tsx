import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { Button, Card } from '../components/ui'
import { api } from '../lib/api/social.service'

type Days = 7 | 30 | 90

const number = (value: number) => new Intl.NumberFormat().format(value)

export function AnalyticsPage() {
  const [days, setDays] = useState<Days>(30)
  const query = useQuery({
    queryKey: ['social', 'analytics', days],
    queryFn: () => api.analytics(days),
  })
  const totals = query.data?.totals

  return (
    <section>
      <PageHeader
        title="Analytics"
        description="Aggregate product activity. Only administrators can access these metrics."
        action={
          <div className="flex flex-wrap gap-2" aria-label="Analytics date range">
            {([7, 30, 90] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={days === value ? 'primary' : 'secondary'}
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {value} days
              </Button>
            ))}
          </div>
        }
      />

      {query.isLoading ? <Loading /> : null}
      <ErrorNote error={query.error} onRetry={() => void query.refetch()} />

      {totals ? (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ['Active users', totals.activeUsers],
              ['New accounts', totals.newUsers],
              ['Posts created', totals.posts],
              ['New follows', totals.follows],
              ['Likes', totals.likes],
              ['Comments', totals.comments],
            ].map(([label, value]) => (
              <Card key={label} className="space-y-2">
                <p className="text-sm text-slate-500">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{number(Number(value))}</p>
              </Card>
            ))}
          </div>

          <Card className="space-y-3">
            <div>
              <h2 className="font-semibold">Daily activity</h2>
              <p className="text-xs text-slate-500">UTC calendar dates · last {days} days</p>
            </div>
            {query.data?.daily.length === 0 ? <Empty>No activity recorded in this period.</Empty> : null}
            {query.data?.daily.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th scope="col" className="px-2 py-2 font-medium">Date</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Users</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Posts</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Follows</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Likes</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">Comments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.daily.map((row) => (
                      <tr key={row.day} className="border-b border-slate-100 last:border-0">
                        <th scope="row" className="px-2 py-2 font-medium">{row.day}</th>
                        <td className="px-2 py-2 text-right tabular-nums">{number(row.users)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{number(row.posts)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{number(row.follows)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{number(row.likes)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{number(row.comments)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}
    </section>
  )
}
