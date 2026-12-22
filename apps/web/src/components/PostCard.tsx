import { Link } from 'react-router-dom'
import { api, imageUrl, type Post } from '../lib/api/social.service'
import { timeAgo } from '../lib/format'
import { useSocialMutation } from '../lib/social.hooks'
import { useCurrentUser } from '../lib/auth'
import { Avatar } from './Avatar'
import { ErrorNote } from './Status'
import { Button, Card } from './ui'

export function PostCard({ post }: { post: Post }) {
  const like = useSocialMutation((liked: boolean) => api.setLike(post.id, liked))
  const liked = like.isPending ? like.variables : post.likedByMe
  const bookmark = useSocialMutation((saved: boolean) => api.setBookmark(post.id, saved))
  const report = useSocialMutation((reason: string) => api.report(post.id, reason))
  const currentUser = useCurrentUser().data?.user
  const saved = bookmark.isPending ? bookmark.variables : post.bookmarkedByMe
  const likeCount = post.likeCount + Number(liked) - Number(post.likedByMe)

  return (
    <Card className="space-y-4">
      <div className="flex items-start gap-3">
        <Avatar name={post.author.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link to={`/profile/${post.author.username}`} className="font-semibold hover:underline">
              {post.author.name}
            </Link>
            <span className="text-sm text-slate-500">@{post.author.username}</span>
            <span className="text-sm text-slate-400">/</span>
            <span className="text-sm text-slate-500">{timeAgo(post.createdAt)}</span>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">{post.content}</p>
        </div>
      </div>

      {post.imageIds.length > 0 ? (
        <div className={`grid gap-2 ${post.imageIds.length > 1 ? 'grid-cols-2' : ''}`}>
          {post.imageIds.map((id, index) => (
            <a key={id} href={imageUrl(id)} target="_blank" rel="noreferrer">
              <img
                src={imageUrl(id)}
                alt={`Image ${index + 1} posted by ${post.author.name}`}
                loading="lazy"
                className="aspect-video w-full rounded-md bg-slate-100 object-contain"
              />
            </a>
          ))}
        </div>
      ) : null}

      {post.tags.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {post.tags.map((tag) => (
            <Link
              key={tag}
              to={`/search?q=${tag}`}
              className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              #{tag}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={liked}
          className={liked ? '!text-blue-700' : ''}
          disabled={like.isPending}
          onClick={() => like.mutate(!post.likedByMe)}
        >
          {liked ? 'Liked' : 'Like'} {likeCount}
        </Button>
        <Link
          to={`/posts/${post.id}`}
          className="inline-flex h-8 items-center rounded-md px-3 text-sm font-medium text-slate-950 transition-colors hover:bg-slate-100"
        >
          Comments {post.commentCount}
        </Link>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={saved}
          disabled={bookmark.isPending}
          onClick={() => bookmark.mutate(!post.bookmarkedByMe)}
        >
          {saved ? 'Saved' : 'Save'}
        </Button>
        {currentUser && currentUser.username !== post.author.username ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            disabled={report.isPending || report.isSuccess}
            onClick={() => {
              const reason = window.prompt('Why are you reporting this post?')?.trim()
              if (reason) report.mutate(reason.slice(0, 200))
            }}
          >
            {report.isSuccess ? 'Reported' : 'Report'}
          </Button>
        ) : null}
        <ErrorNote error={bookmark.error ?? report.error} />
        {like.isError ? (
          <span role="alert" className="text-xs text-red-700">
            Could not update like
          </span>
        ) : null}
      </div>
    </Card>
  )
}
