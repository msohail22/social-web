import { useState, type FormEvent } from 'react'
import { api } from '../lib/api/social.service'
import { useSocialMutation } from '../lib/social.hooks'
import { ErrorNote } from './Status'
import { Button, Card, Input, Textarea } from './ui'

export function PostComposer({ onPosted }: { onPosted?: () => void }) {
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const create = useSocialMutation(api.createPost)

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate(
      { content, tags: tags.split(/[,\s]+/).filter(Boolean) },
      {
        onSuccess: () => {
          setContent('')
          setTags('')
          onPosted?.()
        },
      },
    )
  }

  return (
    <Card>
      <form className="space-y-3" onSubmit={submit}>
        <Textarea
          aria-label="Post"
          placeholder="What is happening?"
          maxLength={500}
          value={content}
          onChange={(event) => setContent(event.target.value)}
        />
        <Input
          aria-label="Tags"
          placeholder="Tags, for example: react, design"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
        />
        <ErrorNote error={create.error} />
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-slate-500">{content.length}/500</span>
          <Button type="submit" isLoading={create.isPending} disabled={!content.trim()}>
            Post
          </Button>
        </div>
      </form>
    </Card>
  )
}
