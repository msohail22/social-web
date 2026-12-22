import { PageHeader } from '../components/PageHeader'
import { PostList } from '../components/PostList'

export function ExplorePage() {
  return (
    <section>
      <PageHeader title="Explore" description="Recent posts from everyone." />
      <PostList filter={{}} empty="No posts yet." />
    </section>
  )
}
