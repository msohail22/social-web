import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { Empty, ErrorNote, Loading } from '../components/Status'
import { Button, Card, Input } from '../components/ui'
import { api } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'

export function MessagesPage() {
  const [username, setUsername] = useState('')
  const [filter, setFilter] = useState('')
  const navigate = useNavigate()
  const query = useQuery({
    queryKey: ['social', 'messages'],
    queryFn: api.conversations,
    refetchInterval: 15_000,
  })
  const start = useSocialMutation(api.startConversation)
  const conversations = useMemo(
    () => (query.data?.conversations ?? []).filter((item) =>
      `${item.name} ${item.username} ${item.preview}`.toLowerCase().includes(filter.toLowerCase()),
    ),
    [query.data, filter],
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    const handle = username.trim().replace(/^@/, '')
    if (!handle) return
    start.mutate(handle, { onSuccess: (result) => navigate(`/messages/${result.conversation.id}`) })
  }

  return (
    <section>
      <PageHeader title="Messages" description="Private conversations with people in your network." />
      <div className="grid max-w-3xl gap-4">
        <Card className="space-y-3">
          <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
            <Input
              aria-label="Username to message"
              placeholder="Start a conversation by username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
            <Button type="submit" isLoading={start.isPending} disabled={!username.trim()}>
              New message
            </Button>
          </form>
          <ErrorNote error={start.error} />
        </Card>
        <Input
          aria-label="Search conversations"
          placeholder="Search conversations"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        {query.isLoading ? <Loading /> : null}
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
        {query.data && conversations.length === 0 ? (
          <Empty>{filter ? 'No matching conversations.' : 'No messages yet. Start a conversation above.'}</Empty>
        ) : null}
        {conversations.map((conversation) => (
          <Link key={conversation.id} to={`/messages/${conversation.id}`}>
            <Card className="flex items-center gap-3 transition-colors hover:border-blue-300">
              <Avatar name={conversation.name} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="font-semibold">{conversation.name}</p>
                  <span className="shrink-0 text-xs text-slate-500">{timeAgo(conversation.updatedAt)}</span>
                </div>
                <p className="text-sm text-slate-500">@{conversation.username}</p>
                <p className="mt-1 truncate text-sm text-slate-700">{conversation.preview}</p>
              </div>
              {conversation.unreadCount > 0 ? (
                <span aria-label={`${conversation.unreadCount} unread messages`} className="rounded-full bg-blue-600 px-2 py-1 text-xs font-semibold text-white">
                  {conversation.unreadCount}
                </span>
              ) : null}
            </Card>
          </Link>
        ))}
      </div>
    </section>
  )
}
