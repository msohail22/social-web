import { PageHeader } from '../components/PageHeader'
import { Empty } from '../components/Status'

export function BookmarksPage() {
  return (
    <section>
      <PageHeader title="Bookmarks" description="Posts you saved for later." />
      <div className="max-w-3xl">
        <Empty>Bookmarks are not available yet.</Empty>
      </div>
    </section>
  )
}
