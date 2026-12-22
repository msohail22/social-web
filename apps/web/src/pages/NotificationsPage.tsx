import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { Button, Card } from '../components/ui'
import { api } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'

const actions = { like: 'liked your post', comment: 'commented on your post', follow: 'followed you' }

export function NotificationsPage() {
  const query = useQuery({ queryKey: ['social', 'notifications'], queryFn: api.notifications, refetchInterval: 30_000 })
  const markRead = useSocialMutation(api.markNotificationsRead)
  const items = query.data?.notifications ?? []

  return (
    <section>
      <PageHeader
        title="Notifications"
        description="Likes, comments and new followers."
        action={
          items.some((item) => !item.read) ? (
            <Button variant="secondary" isLoading={markRead.isPending} onClick={() => markRead.mutate(undefined)}>
              Mark all read
            </Button>
          ) : null
        }
      />

      <div className="grid max-w-3xl gap-3">
        {query.isLoading ? <Loading /> : null}
        <ErrorNote error={query.error ?? markRead.error} onRetry={() => void query.refetch()} />
        {query.data && items.length === 0 ? <Empty>No notifications yet.</Empty> : null}
        {items.map((item) => (
          <Link key={item.id} to={item.postId ? `/posts/${item.postId}` : `/profile/${item.actor.username}`}>
            <Card className={item.read ? '' : '!border-blue-300 !bg-blue-50'}>
              <p className="text-sm">
                <span className="font-semibold">{item.actor.name}</span> {actions[item.type]}
                {item.read ? null : <span className="sr-only"> (unread)</span>}
              </p>
              <p className="mt-1 text-xs text-slate-500">{timeAgo(item.createdAt)}</p>
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}
