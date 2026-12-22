import type { PostFilter } from '../lib/api/social.service'
import { usePosts } from '../lib/social.hooks'
import { PostCard } from './PostCard'
import { Empty, ErrorNote, Loading } from './Status'
import { Button } from './ui'

export function PostList({ filter, empty }: { filter: PostFilter; empty: string }) {
  const query = usePosts(filter)
  const posts = query.data?.pages.flatMap((page) => page.posts) ?? []

  if (query.isLoading) return <Loading />

  return (
    <div className="grid content-start gap-4">
      <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
      {posts.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
      {!query.error && posts.length === 0 ? <Empty>{empty}</Empty> : null}
      {query.hasNextPage ? (
        <Button variant="secondary" isLoading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Load more
        </Button>
      ) : null}
    </div>
  )
}
