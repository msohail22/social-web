import { PageHeader } from '../components/PageHeader'
import { PostComposer } from '../components/PostComposer'
import { PostList } from '../components/PostList'

export function HomePage() {
  return (
    <section>
      <PageHeader title="Home" description="Recent posts from you and the people you follow." />
      <div className="grid gap-4">
        <PostComposer />
        <PostList filter={{ scope: 'feed' }} empty="Your feed is empty. Write a post or follow people from Explore." />
      </div>
    </section>
  )
}
