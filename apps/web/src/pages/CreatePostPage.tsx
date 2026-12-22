import { useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { PostComposer } from '../components/PostComposer'

export function CreatePostPage() {
  const navigate = useNavigate()

  return (
    <section>
      <PageHeader title="Create post" description="Write a new post for your followers." />
      <div className="max-w-2xl">
        <PostComposer onPosted={() => void navigate('/')} />
      </div>
    </section>
  )
}
