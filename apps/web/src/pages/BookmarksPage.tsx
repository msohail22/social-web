import { PageHeader } from '../components/PageHeader'
import { PostList } from '../components/PostList'

export function BookmarksPage() {
  return (
    <section>
      <PageHeader title="Bookmarks" description="Posts you saved for later." />
      <div className="max-w-3xl">
        <PostList filter={{ scope: 'bookmarks' }} empty="Nothing saved yet. Use Save on any post." />
      </div>
    </section>
  )
}
