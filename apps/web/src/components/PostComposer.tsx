import { useState, type FormEvent } from 'react'
import { api } from '../lib/api/social.service'
import { useSocialMutation } from '../lib/social.hooks'
import { ErrorNote } from './Status'
import { Button, Card, Input, Textarea } from './ui'

export function PostComposer({ onPosted }: { onPosted?: () => void }) {
  const [content, setContent] = useState('')
  const [tags, setTags] = useState('')
  const [images, setImages] = useState<{ file: File; preview: string }[]>([])
  const create = useSocialMutation(api.createPost)

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate(
      { content, tags: tags.split(/[,\s]+/).filter(Boolean), files: images.map((image) => image.file) },
      {
        onSuccess: () => {
          setContent('')
          setTags('')
          images.forEach((image) => URL.revokeObjectURL(image.preview))
          setImages([])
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
        {images.length > 0 ? (
          <ul className="grid grid-cols-4 gap-2">
            {images.map((image, index) => (
              <li key={image.preview} className="space-y-1">
                <img src={image.preview} alt={image.file.name} className="aspect-square w-full rounded-md object-cover" />
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  aria-label={`Remove ${image.file.name}`}
                  disabled={create.isPending}
                  onClick={() => {
                    URL.revokeObjectURL(image.preview)
                    setImages(images.filter((_, other) => other !== index))
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <label className="block text-sm font-medium text-slate-700">
          Add images (up to 4)
          <input
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            multiple
            disabled={images.length >= 4 || create.isPending}
            className="mt-1 block w-full text-sm"
            onChange={(event) => {
              const added = [...(event.target.files ?? [])]
                .slice(0, 4 - images.length)
                .map((file) => ({ file, preview: URL.createObjectURL(file) }))
              setImages([...images, ...added])
              event.target.value = ''
            }}
          />
        </label>
        {create.isPending && images.length > 0 ? (
          <p role="status" className="text-sm text-slate-500">
            Uploading
          </p>
        ) : null}
        <ErrorNote error={create.error} />
        <div className="flex items-center justify-end gap-3">
          <span className="text-xs text-slate-500">{content.length}/500</span>
          <Button type="submit" isLoading={create.isPending} disabled={!content.trim() && images.length === 0}>
            Post
          </Button>
        </div>
      </form>
    </Card>
  )
}
