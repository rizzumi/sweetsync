import { useEffect, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Loader2, Plus, ShieldCheck, UserRound } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PageHeader } from '@/components/sweetsync/parts'
import { initials } from '@/lib/format'
import { api, type ApiUser } from '@/lib/api'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/_app/users')({
  head: () => ({ meta: [{ title: 'Users & Roles · SweetSync' }] }),
  component: UsersPage,
})

function UsersPage() {
  const { user } = useSweetSync()
  const [users, setUsers] = useState<ApiUser[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'owner' | 'staff'>('staff')

  useEffect(() => {
    let active = true
    api
      .users()
      .then(({ users: list }) => {
        if (active) setUsers(list)
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load accounts.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const onCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setSuccess(null)
    setSaving(true)
    try {
      await api.createUser({
        name: name.trim(),
        username: username.trim(),
        password,
        role,
      })
      setName('')
      setUsername('')
      setPassword('')
      setRole('staff')
      setSuccess('Employee account created successfully.')
      const refreshed = await api.users()
      setUsers(refreshed.users)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create account.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Administration"
        title="Users & Roles"
        description="Create and manage employee accounts for the owner and staff in the MySQL employee table."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.85fr)]">
        <section className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-semibold">Employee accounts</h2>
            <span className="text-[13.5px] text-muted-foreground">
              {users.length} account(s)
            </span>
          </div>
          {loading ? (
            <div className="flex items-center gap-2.5 py-10 text-[14.5px] text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" /> Loading accounts…
            </div>
          ) : (
            users.map((account) => (
              <article
                key={account.employee_id}
                className="flex items-center gap-4 rounded-xl border bg-card p-5"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-[15px] font-bold text-primary-foreground">
                  {initials(account.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-semibold">
                    {account.name}
                  </p>
                  <p className="truncate text-[13.5px] text-muted-foreground">
                    @{account.username} · Employee ID #{account.employee_id}
                  </p>
                </div>
                <span className="rounded-full bg-accent px-3 py-1 text-[12.5px] font-semibold text-accent-foreground">
                  {account.role === 'owner' ? 'Owner / Admin' : 'Staff'}
                </span>
                <span
                  title={account.is_active ? 'Active' : 'Inactive'}
                  className={`h-3 w-3 rounded-full ${account.is_active ? 'bg-emerald-500' : 'bg-muted'}`}
                />
              </article>
            ))
          )}
          {!loading && users.length === 0 && (
            <p className="rounded-xl border border-dashed p-6 text-[14.5px] text-muted-foreground">
              No employee accounts found.
            </p>
          )}
        </section>

        <section className="h-fit rounded-xl border bg-card p-6">
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-accent p-2.5 text-accent-foreground">
              <UserRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[17px] font-semibold">
                Create employee account
              </h2>
              <p className="text-[13.5px] text-muted-foreground">
                Only the owner can create accounts.
              </p>
            </div>
          </div>
          <form onSubmit={onCreate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="employee-name">Full name</Label>
              <Input
                id="employee-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={100}
                placeholder="Employee full name"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employee-username">Username</Label>
              <Input
                id="employee-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
                maxLength={50}
                autoComplete="off"
                placeholder="e.g. liza.staff"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employee-password">Temporary password</Label>
              <Input
                id="employee-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="employee-role">Role</Label>
              <Select
                value={role}
                onValueChange={(v) => setRole(v as 'owner' | 'staff')}
              >
                <SelectTrigger id="employee-role" className="h-10.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="staff">Staff</SelectItem>
                  <SelectItem value="owner">Owner / Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {success && (
              <Alert>
                <AlertDescription>{success}</AlertDescription>
              </Alert>
            )}
            <Button
              type="submit"
              className="w-full"
              disabled={saving || user?.role !== 'owner'}
            >
              {saving ? <Loader2 className="animate-spin" /> : <Plus />} Create
              account
            </Button>
            {user?.role !== 'owner' && (
              <p className="text-[13px] text-muted-foreground">
                Your account does not have permission to create employees.
              </p>
            )}
            <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              Passwords are securely hashed with bcrypt before being stored in
              MySQL.
            </p>
          </form>
        </section>
      </div>
    </div>
  )
}
