import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { PostCard } from '../components/PostCard'
import { ErrorNote, Loading } from '../components/Status'
import { Button, Card, Input } from '../components/ui'
import { api } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'
import { useRealtimeSocket } from '../lib/realtime'

export function PostDetailPage() {
  const { postId = '' } = useParams()
  const [draft, setDraft] = useState('')
  const queryClient = useQueryClient()
  const realtime = useRealtimeSocket(
    `/api/v1/realtime/posts/${encodeURIComponent(postId)}`,
    (event) => {
      const payload = event as { type?: string }
      if (payload.type?.startsWith('post.') || payload.type === 'comment.created') {
        void queryClient.invalidateQueries({ queryKey: ['social', 'post', postId] })
        void queryClient.invalidateQueries({ queryKey: ['social', 'comments', postId] })
        void queryClient.invalidateQueries({ queryKey: ['social', 'posts'] })
      }
    },
  )
  const post = useQuery({ queryKey: ['social', 'post', postId], queryFn: () => api.post(postId) })
  const comments = useQuery({ queryKey: ['social', 'comments', postId], queryFn: () => api.comments(postId) })
  const add = useSocialMutation((content: string) => api.addComment(postId, content))
  const report = useSocialMutation(({ commentId, reason }: { commentId: string; reason: string }) =>
    api.reportComment(postId, commentId, reason),
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    add.mutate(draft, { onSuccess: () => setDraft('') })
  }

  if (post.error) return <ErrorNote error={post.error} onRetry={() => void post.refetch()} />
  if (!post.data) return <Loading />

  return (
    <section>
      <PageHeader title="Post" description={<span>View the full conversation for this post. <span className="text-xs" role="status">Realtime: {realtime}</span></span>} />
      <div className="grid max-w-3xl gap-4">
        <PostCard post={post.data.post} />
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">Comments</h2>
          <ErrorNote error={comments.error} onRetry={() => void comments.refetch()} />
          {comments.data?.comments.map((comment) => (
            <div key={comment.id} className="rounded-md bg-slate-50 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">
                    <Link to={`/profile/${comment.author.username}`} className="hover:underline">{comment.author.name}</Link>
                    <span className="ml-2 font-normal text-slate-500">{timeAgo(comment.createdAt)}</span>
                  </p>
                  <p className="mt-1 break-words text-sm text-slate-700">{comment.content}</p>
                </div>
                <Button variant="ghost" size="sm" disabled={report.isPending}
                  onClick={() => {
                    const reason = window.prompt('Why are you reporting this comment?')?.trim()
                    if (reason) report.mutate({ commentId: comment.id, reason: reason.slice(0, 200) })
                  }}>
                  Report
                </Button>
              </div>
            </div>
          ))}
          {comments.data?.comments.length === 0 ? <p className="text-sm text-slate-500">No comments yet.</p> : null}
          <ErrorNote error={report.error} />
          <form className="flex gap-2 pt-2" onSubmit={submit}>
            <Input aria-label="Comment" placeholder="Write a comment" maxLength={300}
              value={draft} onChange={(event) => setDraft(event.target.value)} />
            <Button type="submit" isLoading={add.isPending} disabled={!draft.trim()}>Reply</Button>
          </form>
          <ErrorNote error={add.error} />
        </Card>
      </div>
    </section>
  )
}
