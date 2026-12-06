import { useEffect, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  UserCheck,
  UserRound,
  UserX,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
  const { user, branchEnabled, branches } = useSweetSync()
  const [users, setUsers] = useState<ApiUser[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'owner' | 'staff'>('staff')
  const [branchId, setBranchId] = useState<string>('')
  const [updatingBranchId, setUpdatingBranchId] = useState<number | null>(null)
  const [toggleTarget, setToggleTarget] = useState<ApiUser | null>(null)
  const [toggleBusy, setToggleBusy] = useState(false)
  const submittingRef = useRef(false)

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
    if (submittingRef.current) return
    setError(null)
    setSuccess(null)
    if (!name.trim()) {
      setError('Full name is required.')
      return
    }
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.')
      return
    }
    if (password.length < 8) {
      setError('Temporary password must be at least 8 characters.')
      return
    }
    if (branchEnabled && role === 'staff' && !branchId) {
      setError('Select an assigned branch (Cabiao or Pampanga) for staff.')
      return
    }
    submittingRef.current = true
    setSaving(true)
    try {
      await api.createUser({
        name: name.trim(),
        username: username.trim(),
        password,
        role,
        branch_id: branchEnabled
          ? role === 'staff'
            ? Number(branchId)
            : null
          : undefined,
      })
      setName('')
      setUsername('')
      setPassword('')
      setRole('staff')
      setBranchId('')
      setSuccess('Employee account created successfully.')
      toast.success('Employee account created.')
      const refreshed = await api.users()
      setUsers(refreshed.users)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create account.',
      )
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  const handleBranchChange = async (account: ApiUser, nextBranchId: number) => {
    setUpdatingBranchId(account.employee_id)
    try {
      const res = await api.updateUserBranch(account.employee_id, nextBranchId)
      setUsers((prev) =>
        prev.map((u) => (u.employee_id === account.employee_id ? res.user : u)),
      )
      toast.success(
        `Assigned ${res.user.name} to ${res.user.branch_name ?? 'selected branch'}.`,
      )
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Unable to update employee branch.',
      )
    } finally {
      setUpdatingBranchId(null)
    }
  }

  const confirmToggleStatus = async () => {
    if (!toggleTarget) return
    setToggleBusy(true)
    try {
      const nextActive = !toggleTarget.is_active
      await api.toggleUserStatus(toggleTarget.employee_id, nextActive)
      toast.success(
        `${toggleTarget.name} ${nextActive ? 'reactivated' : 'deactivated'}.`,
      )
      setToggleTarget(null)
      const refreshed = await api.users()
      setUsers(refreshed.users)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Unable to update employee account status.',
      )
    } finally {
      setToggleBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Administration"
        title="Users & Roles"
      />
      <div className="grid gap-5 sm:gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(360px,0.85fr)]">
        <section className="min-w-0 space-y-3 sm:space-y-3.5">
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
                className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 sm:flex-nowrap sm:gap-4 sm:p-5"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-[14px] font-bold text-primary-foreground sm:h-12 sm:w-12 sm:text-[15px]">
                  {initials(account.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold sm:text-[16px]">
                    {account.name}
                  </p>
                  <p className="truncate text-[12.5px] text-muted-foreground sm:text-[13.5px]">
                    @{account.username} · Employee ID #{account.employee_id}
                  </p>
                </div>
                <div className="flex flex-wrap shrink-0 items-center gap-2">
                  {branchEnabled ? (
                    account.role === 'owner' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2.5 py-0.5 text-[11.5px] font-semibold text-foreground">
                        <MapPin className="h-3 w-3 text-primary" />
                        All Branches
                      </span>
                    ) : user?.role === 'owner' ? (
                      <Select
                        value={
                          account.branch_id ? String(account.branch_id) : ''
                        }
                        onValueChange={(v) =>
                          void handleBranchChange(account, Number(v))
                        }
                        disabled={updatingBranchId === account.employee_id}
                      >
                        <SelectTrigger
                          aria-label={`Assigned branch for ${account.name}`}
                          className={`h-8 w-[160px] text-[12px] font-medium ${
                            !account.branch_id
                              ? 'border-warning/60 bg-warning-soft/50 text-warning'
                              : ''
                          }`}
                        >
                          <SelectValue placeholder="Unassigned branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {branches.map((b) => (
                            <SelectItem
                              key={b.branch_id}
                              value={String(b.branch_id)}
                            >
                              {b.branch_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                          account.branch_name
                            ? 'border bg-muted/50 text-foreground'
                            : 'bg-warning-soft text-warning'
                        }`}
                      >
                        <MapPin className="h-3 w-3" />
                        {account.branch_name ?? 'Unassigned branch'}
                      </span>
                    )
                  ) : null}
                  <span className="rounded-full bg-accent px-3 py-1 text-[12px] font-semibold text-accent-foreground sm:text-[12.5px]">
                    {account.role === 'owner' ? 'Owner / Admin' : 'Staff'}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${
                      account.is_active
                        ? 'bg-success-soft text-success'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {account.is_active ? 'Active' : 'Inactive'}
                  </span>
                  {user?.role === 'owner' &&
                  account.employee_id !== user.employeeId ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setToggleTarget(account)}
                    >
                      {account.is_active ? (
                        <>
                          <UserX className="h-3.5 w-3.5 text-destructive" />
                          Deactivate
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5 text-success" />
                          Reactivate
                        </>
                      )}
                    </Button>
                  ) : null}
                </div>
              </article>
            ))
          )}
          {!loading && users.length === 0 && (
            <p className="rounded-xl border border-dashed p-6 text-[14.5px] text-muted-foreground">
              No employee accounts found.
            </p>
          )}
        </section>

        <section className="h-fit min-w-0 rounded-xl border bg-card p-4 sm:p-6">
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
            {branchEnabled ? (
              role === 'staff' ? (
                <div className="space-y-1.5">
                  <Label htmlFor="employee-branch">Assigned Branch *</Label>
                  <Select value={branchId} onValueChange={setBranchId}>
                    <SelectTrigger
                      id="employee-branch"
                      className="h-10.5 w-full"
                    >
                      <SelectValue placeholder="Select Cabiao or Pampanga Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem
                          key={b.branch_id}
                          value={String(b.branch_id)}
                        >
                          {b.branch_name} ({b.branch_code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <p className="rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-[12.5px] text-muted-foreground">
                  Owner / Admin accounts automatically access both Cabiao and
                  Pampanga branches.
                </p>
              )
            ) : null}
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

      <Dialog
        open={Boolean(toggleTarget)}
        onOpenChange={(open) => !open && !toggleBusy && setToggleTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {toggleTarget?.is_active
                ? 'Deactivate employee account?'
                : 'Reactivate employee account?'}
            </DialogTitle>
            <DialogDescription>
              {toggleTarget?.is_active ? (
                <>
                  Deactivating{' '}
                  <span className="font-semibold text-foreground">
                    {toggleTarget.name} (@{toggleTarget.username})
                  </span>{' '}
                  blocks them from signing in while preserving all historical
                  sales, inventory movements, and audit logs linked to their
                  account.
                </>
              ) : (
                <>
                  Reactivating{' '}
                  <span className="font-semibold text-foreground">
                    {toggleTarget?.name} (@{toggleTarget?.username})
                  </span>{' '}
                  restores their ability to sign in with their assigned role.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={toggleBusy}
              onClick={() => setToggleTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant={toggleTarget?.is_active ? 'destructive' : 'default'}
              disabled={toggleBusy}
              onClick={() => void confirmToggleStatus()}
            >
              {toggleBusy ? <Loader2 className="animate-spin" /> : null}
              {toggleTarget?.is_active ? 'Deactivate account' : 'Reactivate'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
