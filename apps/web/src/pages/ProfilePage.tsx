import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Avatar } from '../components/Avatar'
import { FollowButton } from '../components/FollowButton'
import { PageHeader } from '../components/PageHeader'
import { PostList } from '../components/PostList'
import { ErrorNote, Loading } from '../components/Status'
import { Button, Card } from '../components/ui'
import { api, type Profile } from '../lib/api/social.service'
import { useCurrentUser } from '../lib/auth'
import { useSocialMutation } from '../lib/social.hooks'

export function ProfilePage() {
  const params = useParams()
  const currentUser = useCurrentUser().data?.user
  const username = params.username ?? currentUser?.username ?? ''
  const profile = useQuery({
    queryKey: ['social', 'profile', username],
    queryFn: () => api.profile(username),
    enabled: Boolean(username),
  })
  const person = profile.data?.user

  if (profile.error) return <ErrorNote error={profile.error} onRetry={() => void profile.refetch()} />
  if (!person) return <Loading />

  return (
    <section>
      <PageHeader title={person.name} description={`@${person.username}`} />
      <div className="grid gap-4">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Avatar name={person.name} className="size-20 text-xl" />
            {person.isMe ? (
              <Link to="/profile/edit" className="inline-flex h-10 items-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium hover:bg-slate-100">
                Edit profile
              </Link>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Restrictions person={person} />
                {!person.isBlocked ? <FollowButton person={person} /> : null}
                <MessageButton username={person.username} />
                <ReportProfileButton username={person.username} />
              </div>
            )}
          </div>
          {person.bio ? <p className="max-w-2xl text-sm leading-6 text-slate-700">{person.bio}</p> : null}
          {!person.isMe && person.mutualCount > 0 ? (
            <p className="text-sm text-slate-500">Followed by {person.mutualCount} people you follow</p>
          ) : null}
          <div className="flex flex-wrap gap-3 text-sm text-slate-600">
            <Link to={`/profile/${person.username}/followers`} className="hover:underline">
              <span className="font-semibold text-slate-950">{person.followerCount}</span> followers
            </Link>
            <Link to={`/profile/${person.username}/following`} className="hover:underline">
              <span className="font-semibold text-slate-950">{person.followingCount}</span> following
            </Link>
            <span><span className="font-semibold text-slate-950">{person.postCount}</span> posts</span>
          </div>
        </Card>
        <PostList filter={{ author: person.username }} empty="No posts yet." />
      </div>
    </section>
  )
}

function Restrictions({ person }: { person: Profile }) {
  const change = useSocialMutation(({ kind, on }: { kind: 'block' | 'mute'; on: boolean }) =>
    api.setRestriction(person.username, kind, on),
  )
  return (
    <>
      <Button variant="ghost" size="sm" disabled={change.isPending}
        onClick={() => change.mutate({ kind: 'mute', on: !person.isMuted })}>
        {person.isMuted ? 'Unmute' : 'Mute'}
      </Button>
      <Button variant="ghost" size="sm" disabled={change.isPending}
        onClick={() => {
          if (person.isBlocked || window.confirm(`Block @${person.username}?`)) {
            change.mutate({ kind: 'block', on: !person.isBlocked })
          }
        }}>
        {person.isBlocked ? 'Unblock' : 'Block'}
      </Button>
      <ErrorNote error={change.error} />
    </>
  )
}

function MessageButton({ username }: { username: string }) {
  const navigate = useNavigate()
  const start = useSocialMutation(api.startConversation)
  return (
    <Button size="sm" variant="secondary" disabled={start.isPending}
      onClick={() => start.mutate(username, { onSuccess: (result) => navigate(`/messages/${result.conversation.id}`) })}>
      Message
    </Button>
  )
}

function ReportProfileButton({ username }: { username: string }) {
  const report = useSocialMutation((reason: string) => api.reportProfile(username, reason))
  const [reported, setReported] = useState(false)
  return (
    <>
      <Button size="sm" variant="ghost" disabled={report.isPending || reported}
        onClick={() => {
          const reason = window.prompt(`Why are you reporting @${username}?`)?.trim()
          if (reason) report.mutate(reason.slice(0, 200), { onSuccess: () => setReported(true) })
        }}>
        {reported ? 'Reported' : 'Report'}
      </Button>
      <ErrorNote error={report.error} />
    </>
  )
}
