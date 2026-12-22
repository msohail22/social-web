import { api, type Profile } from '../lib/api/social.service'
import { useSocialMutation } from '../lib/social.hooks'
import { Button } from './ui'

export function FollowButton({ person }: { person: Profile }) {
  const follow = useSocialMutation((next: boolean) => api.setFollow(person.username, next))

  if (person.isMe) return null

  // Optimistic: show the requested state while the request is in flight.
  const following = follow.isPending ? follow.variables : person.isFollowing

  return (
    <div className="shrink-0 text-right">
      <Button
        variant={following ? 'ghost' : 'secondary'}
        size="sm"
        aria-pressed={following}
        disabled={follow.isPending}
        onClick={() => follow.mutate(!person.isFollowing)}
      >
        {following ? 'Following' : 'Follow'}
      </Button>
      {follow.isError ? (
        <p role="alert" className="mt-1 text-xs text-red-700">
          Could not update
        </p>
      ) : null}
    </div>
  )
}
