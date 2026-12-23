import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { PageHeader } from '../components/PageHeader'
import { ErrorNote, Loading } from '../components/Status'
import { Button, Card, Input } from '../components/ui'
import { api } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'
import { useRealtimeSocket } from '../lib/realtime'

export function ChatPage() {
  const { chatId = '' } = useParams()
  const [draft, setDraft] = useState('')
  const queryClient = useQueryClient()
  const realtime = useRealtimeSocket(
    `/api/v1/realtime/conversations/${encodeURIComponent(chatId)}`,
    (event) => {
      const payload = event as { type?: string }
      if (payload.type === 'message.created') {
        void queryClient.invalidateQueries({ queryKey: ['social', 'messages', chatId] })
        void queryClient.invalidateQueries({ queryKey: ['social', 'messages'] })
      }
    },
  )
  const bottom = useRef<HTMLDivElement>(null)
  const query = useQuery({
    queryKey: ['social', 'messages', chatId],
    queryFn: () => api.conversation(chatId),
    enabled: Boolean(chatId),
    refetchInterval: 5_000,
  })
  const send = useSocialMutation((body: string) => api.sendMessage(chatId, body))

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [query.data?.messages.length])

  function submit(event: FormEvent) {
    event.preventDefault()
    const value = draft.trim()
    if (!value) return
    send.mutate(value, { onSuccess: () => setDraft('') })
  }

  if (query.isLoading) return <Loading />
  if (query.error || !query.data) return <ErrorNote error={query.error ?? new Error('Conversation not found.')} onRetry={() => void query.refetch()} />

  const conversation = query.data.conversation
  return (
    <section>
      <PageHeader
        title={conversation.user.name}
        description={
          <Link to={`/profile/${conversation.user.username}`} className="hover:underline">
            @{conversation.user.username}
          </Link>
        }
      />
      <Card className="flex min-h-[32rem] max-w-3xl flex-col gap-4">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-3">
          <Avatar name={conversation.user.name} />
          <div>
            <p className="font-semibold">{conversation.user.name}</p>
            <p className="text-xs text-slate-500">Direct conversation</p>
          </div>
        </div>
        <div aria-live="polite" className="grid min-h-64 flex-1 content-end gap-3">
          {query.data.messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">This is the beginning of your conversation.</p>
          ) : null}
          {query.data.messages.map((message) => (
            <div
              key={message.id}
              className={[
                'max-w-[82%] rounded-lg px-3 py-2 text-sm',
                message.mine
                  ? 'justify-self-end bg-blue-600 text-white'
                  : 'justify-self-start bg-slate-100 text-slate-800',
              ].join(' ')}
            >
              {!message.mine ? <p className="mb-1 text-xs font-semibold">{message.author.name}</p> : null}
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              <p className="mt-1 text-right text-xs opacity-70">{timeAgo(message.createdAt)}</p>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <ErrorNote error={send.error} />
        <form className="flex gap-2 border-t border-slate-200 pt-4" onSubmit={submit}>
          <Input
            aria-label="Message"
            placeholder="Write a message"
            maxLength={2000}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" isLoading={send.isPending} disabled={!draft.trim()}>
            Send
          </Button>
        </form>
        <p className="text-xs text-slate-500" role="status">Realtime: {realtime}</p>
      </Card>
    </section>
  )
}
