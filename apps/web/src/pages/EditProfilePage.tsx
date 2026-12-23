import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { ErrorNote, Loading } from '../components/Status'
import { Button, Card, Input, Textarea } from '../components/ui'
import type { AuthUser } from '../lib/api/auth.service'
import { api } from '../lib/api/social.service'
import { useCurrentUser } from '../lib/auth'
import { authKeys } from '../lib/auth/auth.hooks'
import { useSocialMutation } from '../lib/social.hooks'

export function EditProfilePage() {
  const user = useCurrentUser().data?.user

  return (
    <section>
      <PageHeader title="Edit profile" description="Update how your profile appears across the app." />
      {user ? <ProfileForm user={user} /> : <Loading />}
    </section>
  )
}

function ProfileForm({ user }: { user: AuthUser }) {
  const [form, setForm] = useState({ name: user.name, username: user.username, bio: user.bio })
  const save = useSocialMutation(api.updateProfile)
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  function submit(event: FormEvent) {
    event.preventDefault()
    save.mutate(form, {
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: authKeys.currentUser })
        void navigate('/profile')
      },
    })
  }

  return (
    <Card className="max-w-2xl">
      <form className="space-y-5" onSubmit={submit}>
        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Display name
          <Input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Username
          <Input
            required
            minLength={3}
            maxLength={30}
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        </label>
        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Bio
          <Textarea maxLength={160} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
        </label>
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => void navigate('/profile')}>
            Cancel
          </Button>
          <Button type="submit" isLoading={save.isPending}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  )
}
