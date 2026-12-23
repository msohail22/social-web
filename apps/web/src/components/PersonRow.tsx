import { Link } from 'react-router-dom'
import type { Profile } from '../lib/api/social.service'
import { Avatar } from './Avatar'
import { FollowButton } from './FollowButton'

export function PersonRow({ person }: { person: Profile }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Link to={`/profile/${person.username}`} className="flex min-w-0 items-center gap-3">
        <Avatar name={person.name} className="size-10 text-xs" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-950">{person.name}</p>
          <p className="truncate text-xs text-slate-500">@{person.username}</p>
        </div>
      </Link>
      <FollowButton person={person} />
    </div>
  )
}
