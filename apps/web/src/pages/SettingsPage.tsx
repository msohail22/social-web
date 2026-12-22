import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '../components/PageHeader'
import { ErrorNote, Loading } from '../components/Status'
import { api } from '../lib/api/social.service'
import { useSocialMutation } from '../lib/social.hooks'
import { Button, Card, Input } from '../components/ui'

export function SettingsPage() {
  return (
    <section>
      <PageHeader title="Settings" description="Manage account, privacy, and local data preferences." />

      <div className="grid max-w-3xl gap-4">
        <NotificationPreferences />

        <Card className="space-y-4">
          <h2 className="text-base font-semibold">Account</h2>
          <div className="grid gap-2">
            <label className="text-sm font-medium text-slate-700" htmlFor="email">
              Email
            </label>
            <Input id="email" type="email" defaultValue="you@example.com" />
          </div>
          <Button>Save account</Button>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold">Privacy</h2>
          <div className="flex items-center justify-between gap-4 rounded-md bg-slate-50 p-3">
            <div>
              <p className="text-sm font-medium">Private profile</p>
              <p className="text-sm text-slate-500">Approve followers before they can see your posts.</p>
            </div>
            <Button variant="secondary" size="sm">
              Off
            </Button>
          </div>
        </Card>

        <Card className="space-y-4">
          <h2 className="text-base font-semibold">Local data</h2>
          <p className="text-sm text-slate-600">Export or clear local social data stored on this system.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary">Export data</Button>
            <Button variant="danger">Clear data</Button>
          </div>
        </Card>
      </div>
    </section>
  )
}

function NotificationPreferences() {
  const query = useQuery({ queryKey: ['social', 'preferences'], queryFn: api.preferences })
  const save = useSocialMutation(api.savePreferences)
  const value = save.isPending ? save.variables : query.data

  return (
    <Card className="space-y-3">
      <h2 className="text-base font-semibold">Notifications</h2>
      <ErrorNote error={query.error ?? save.error} />
      {query.isLoading ? <Loading /> : null}
      {value
        ? (['likes', 'comments', 'follows'] as const).map((key) => (
            <label key={key} className="flex items-center gap-3 text-sm capitalize">
              <input
                type="checkbox"
                checked={value[key]}
                disabled={save.isPending}
                onChange={(event) => save.mutate({ ...value, [key]: event.target.checked })}
              />
              {key}
            </label>
          ))
        : null}
    </Card>
  )
}
