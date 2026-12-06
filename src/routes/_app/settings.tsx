import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  Boxes,
  Building2,
  Check,
  ImagePlus,
  Info,
  KeyRound,
  Loader2,
  MapPin,
  ReceiptText,
  RotateCcw,
  Sliders,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { LogoMark } from '@/components/sweetsync/brand'
import { PageHeader } from '@/components/sweetsync/parts'
import { api } from '@/lib/api'
import { DEFAULT_SETTINGS, type DbBranch } from '@/lib/fixtures'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/_app/settings')({
  head: () => ({ meta: [{ title: 'Settings · SweetSync' }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const {
    user,
    branchEnabled,
    branches,
    saveBranch,
    settings,
    updateSettings,
    resetSettings,
    updateCurrentUser,
  } = useSweetSync()

  // Business, Receipt, Inventory & Display form state
  const [name, setName] = useState(settings.name)
  const [tagline, setTagline] = useState(settings.tagline)
  const [location, setLocation] = useState(settings.location)
  const [phone, setPhone] = useState(settings.phone)
  const [email, setEmail] = useState(settings.email)
  const [logoUrl, setLogoUrl] = useState(settings.logoUrl)

  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter)
  const [receiptShowSku, setReceiptShowSku] = useState(settings.receiptShowSku)
  const [receiptShowCashier, setReceiptShowCashier] = useState(
    settings.receiptShowCashier,
  )
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<'80mm' | '58mm'>(
    settings.receiptPaperWidth,
  )

  const [defaultLowStockThreshold, setDefaultLowStockThreshold] = useState(
    String(settings.defaultLowStockThreshold),
  )
  const [showOutOfStockInPos, setShowOutOfStockInPos] = useState(
    settings.showOutOfStockInPos,
  )
  const [compactTables, setCompactTables] = useState(settings.compactTables)

  // Account Profile state (persisted in MySQL employee table)
  const [profileName, setProfileName] = useState(user?.name ?? '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  // Change Password state (persisted in MySQL employee table)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwSaving, setPwSaving] = useState(false)
  const [pwMsg, setPwMsg] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  const handleLogoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (file.size > 1_000_000) {
      toast.error('Please choose a logo image under 1 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const saveAllSettings = (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      toast.error('Business name is required.')
      return
    }
    const threshold = Math.max(0, Math.round(Number(defaultLowStockThreshold) || 0))
    updateSettings({
      name: name.trim(),
      tagline: tagline.trim(),
      location: location.trim(),
      phone: phone.trim(),
      email: email.trim(),
      logoUrl,
      receiptFooter: receiptFooter.trim(),
      receiptShowSku,
      receiptShowCashier,
      receiptPaperWidth,
      defaultLowStockThreshold: threshold,
      showOutOfStockInPos,
      compactTables,
    })
    toast.success('Business, receipt, and inventory settings saved on this browser.')
  }

  const cancelChanges = () => {
    setName(settings.name)
    setTagline(settings.tagline)
    setLocation(settings.location)
    setPhone(settings.phone)
    setEmail(settings.email)
    setLogoUrl(settings.logoUrl)
    setReceiptFooter(settings.receiptFooter)
    setReceiptShowSku(settings.receiptShowSku)
    setReceiptShowCashier(settings.receiptShowCashier)
    setReceiptPaperWidth(settings.receiptPaperWidth)
    setDefaultLowStockThreshold(String(settings.defaultLowStockThreshold))
    setShowOutOfStockInPos(settings.showOutOfStockInPos)
    setCompactTables(settings.compactTables)
    toast.info('Reverted unsaved changes.')
  }

  const restoreDefaults = () => {
    resetSettings()
    setName(DEFAULT_SETTINGS.name)
    setTagline(DEFAULT_SETTINGS.tagline)
    setLocation(DEFAULT_SETTINGS.location)
    setPhone(DEFAULT_SETTINGS.phone)
    setEmail(DEFAULT_SETTINGS.email)
    setLogoUrl(DEFAULT_SETTINGS.logoUrl)
    setReceiptFooter(DEFAULT_SETTINGS.receiptFooter)
    setReceiptShowSku(DEFAULT_SETTINGS.receiptShowSku)
    setReceiptShowCashier(DEFAULT_SETTINGS.receiptShowCashier)
    setReceiptPaperWidth(DEFAULT_SETTINGS.receiptPaperWidth)
    setDefaultLowStockThreshold(String(DEFAULT_SETTINGS.defaultLowStockThreshold))
    setShowOutOfStockInPos(DEFAULT_SETTINGS.showOutOfStockInPos)
    setCompactTables(DEFAULT_SETTINGS.compactTables)
    toast.success('Restored default SweetSync settings.')
  }

  const handleSaveProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    setProfileMsg(null)
    if (!profileName.trim()) {
      setProfileMsg({ type: 'err', text: 'Full name cannot be empty.' })
      return
    }
    setProfileSaving(true)
    try {
      const res = await api.updateProfile({ name: profileName.trim() })
      updateCurrentUser({
        employeeId: res.user.employee_id,
        username: res.user.username,
        name: res.user.name,
        role: res.user.role,
        branchId: res.user.branch_id ?? user?.branchId ?? null,
        branchCode: res.user.branch_code ?? user?.branchCode ?? null,
        branchName: res.user.branch_name ?? user?.branchName ?? null,
      })
      setProfileMsg({
        type: 'ok',
        text: 'Profile display name updated in MySQL employee table.',
      })
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update profile.',
      })
    } finally {
      setProfileSaving(false)
    }
  }

  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault()
    setPwMsg(null)
    if (!currentPassword) {
      setPwMsg({ type: 'err', text: 'Enter your current password.' })
      return
    }
    if (newPassword.length < 8) {
      setPwMsg({
        type: 'err',
        text: 'New password must be at least 8 characters long.',
      })
      return
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPwMsg({
        type: 'err',
        text: 'New password must include at least one letter and one number.',
      })
      return
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({
        type: 'err',
        text: 'New password and confirmation do not match.',
      })
      return
    }

    setPwSaving(true)
    try {
      await api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwMsg({
        type: 'ok',
        text: 'Password securely hashed and updated in MySQL.',
      })
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      })
    } finally {
      setPwSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Administration"
        title="Settings & Account"
      />

      <div className="grid gap-5 sm:gap-6 xl:grid-cols-[1.35fr_1fr]">
        <form onSubmit={saveAllSettings} className="min-w-0 space-y-5 sm:space-y-6" noValidate>
          {/* Business Settings */}
          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold">Business Settings</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Displayed in the sidebar, sign-in screen, and printed receipts
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-muted/40 p-4">
                <LogoMark className="h-16 w-16" logoUrl={logoUrl} />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-semibold">Business Logo</p>
                  <p className="text-[12.5px] text-muted-foreground">
                    Square PNG or JPG recommended (up to 1 MB)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Label
                    htmlFor="logo-upload"
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 text-[13px] font-medium hover:bg-accent"
                  >
                    <ImagePlus className="h-4 w-4" /> Upload Logo
                  </Label>
                  <input
                    id="logo-upload"
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={handleLogoUpload}
                  />
                  {logoUrl !== DEFAULT_SETTINGS.logoUrl ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setLogoUrl(DEFAULT_SETTINGS.logoUrl)}
                    >
                      Reset
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="biz-name">Business name *</Label>
                  <Input
                    id="biz-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="biz-tagline">Business tagline</Label>
                  <Input
                    id="biz-tagline"
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="biz-phone">Contact phone</Label>
                  <Input
                    id="biz-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="biz-email">Contact email</Label>
                  <Input
                    id="biz-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="biz-location">Business address / location</Label>
                <Input
                  id="biz-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* Receipt Settings */}
          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-gold-deep">
                <ReceiptText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold">Receipt Settings</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Customize receipt footer message and thermal print format
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-footer">Receipt footer message</Label>
                <Textarea
                  id="rcpt-footer"
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  rows={2}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="rcpt-width">Thermal paper width</Label>
                  <Select
                    value={receiptPaperWidth}
                    onValueChange={(v) =>
                      setReceiptPaperWidth(v as '80mm' | '58mm')
                    }
                  >
                    <SelectTrigger id="rcpt-width" className="h-10.5 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="80mm">80mm Standard POS</SelectItem>
                      <SelectItem value="58mm">58mm Compact Thermal</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <label className="flex items-center justify-between rounded-xl border bg-muted/40 px-4 py-3 text-[13.5px] font-medium">
                  <span>Show SKU code</span>
                  <Switch
                    checked={receiptShowSku}
                    onCheckedChange={setReceiptShowSku}
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border bg-muted/40 px-4 py-3 text-[13.5px] font-medium">
                  <span>Show cashier name</span>
                  <Switch
                    checked={receiptShowCashier}
                    onCheckedChange={setReceiptShowCashier}
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Inventory & Application Preferences */}
          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-success-soft text-success">
                <Boxes className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold">
                  Inventory &amp; Application Preferences
                </h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Default low-stock threshold and counter display options
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="inv-threshold">
                  Default low-stock threshold
                </Label>
                <Input
                  id="inv-threshold"
                  type="number"
                  min={0}
                  max={9999}
                  value={defaultLowStockThreshold}
                  onChange={(e) => setDefaultLowStockThreshold(e.target.value)}
                  className="tabular"
                />
              </div>

              <label className="flex items-center justify-between rounded-xl border bg-muted/40 px-4 py-3 text-[13.5px] font-medium">
                <span>Show out-of-stock in POS</span>
                <Switch
                  checked={showOutOfStockInPos}
                  onCheckedChange={setShowOutOfStockInPos}
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border bg-muted/40 px-4 py-3 text-[13.5px] font-medium">
                <span>Compact table rows</span>
                <Switch
                  checked={compactTables}
                  onCheckedChange={setCompactTables}
                />
              </label>
            </div>

            <p className="mt-4 flex items-start gap-2 rounded-xl border border-dashed bg-muted/40 p-3.5 text-[12.5px] text-muted-foreground">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-deep" />
              Transparency note: Business, receipt, and display preferences are
              persisted in local browser storage on this workstation until the
              proposed MySQL <code>business_settings</code> table is created.
              They are not yet synchronized across separate devices.
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <Button
                type="button"
                variant="ghost"
                onClick={restoreDefaults}
              >
                <RotateCcw className="h-4 w-4" /> Restore defaults
              </Button>
              <div className="flex items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={cancelChanges}
                >
                  Cancel
                </Button>
                <Button type="submit">
                  <Check className="h-4 w-4" /> Save Preferences
                </Button>
              </div>
            </div>
          </section>
        </form>

        {/* Account Settings (Persisted in MySQL employee table) */}
        <div className="min-w-0 space-y-5 sm:space-y-6">
          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <UserRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold">Account Profile</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Stored in the MySQL <code>employee</code> table
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="mt-5 space-y-4"
              noValidate
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Username</Label>
                  <Input value={`@${user?.username ?? ''}`} disabled />
                </div>
                <div className="space-y-1.5">
                  <Label>Assigned role</Label>
                  <Input
                    value={
                      user?.role === 'owner' ? 'Owner / Admin' : 'Staff'
                    }
                    disabled
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="acc-fullname">Full display name *</Label>
                <Input
                  id="acc-fullname"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  maxLength={100}
                  required
                />
              </div>

              {branchEnabled ? (
                <div className="space-y-1.5">
                  <Label>Assigned branch</Label>
                  <Input
                    value={
                      user?.role === 'owner'
                        ? 'All Branches (Owner / Admin)'
                        : (user?.branchName ?? 'Unassigned branch')
                    }
                    disabled
                  />
                </div>
              ) : null}

              {profileMsg ? (
                <Alert
                  variant={
                    profileMsg.type === 'err' ? 'destructive' : 'default'
                  }
                >
                  <AlertDescription>{profileMsg.text}</AlertDescription>
                </Alert>
              ) : null}

              <Button type="submit" disabled={profileSaving}>
                {profileSaving ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Check />
                )}
                Update Account Name
              </Button>
            </form>
          </section>

          <section className="rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center gap-3 border-b pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-warning-soft text-warning">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-[17px] font-semibold">Change Password</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Updates your bcrypt password hash in MySQL
                </p>
              </div>
            </div>

            <form
              onSubmit={handleChangePassword}
              className="mt-5 space-y-4"
              noValidate
            >
              <div className="space-y-1.5">
                <Label htmlFor="pw-current">Current password *</Label>
                <Input
                  id="pw-current"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pw-new">
                  New password (min 8 chars, letter + number) *
                </Label>
                <Input
                  id="pw-new"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pw-confirm">Confirm new password *</Label>
                <Input
                  id="pw-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </div>

              {pwMsg ? (
                <Alert
                  variant={pwMsg.type === 'err' ? 'destructive' : 'default'}
                >
                  <AlertDescription>{pwMsg.text}</AlertDescription>
                </Alert>
              ) : null}

              <Button type="submit" disabled={pwSaving}>
                {pwSaving ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <Sliders />
                )}
                Update Password
              </Button>
            </form>
          </section>

          {branchEnabled && user?.role === 'owner' ? (
            <BranchLocationsSection
              branches={branches}
              onSaveBranch={saveBranch}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}

function BranchLocationsSection({
  branches,
  onSaveBranch,
}: {
  branches: DbBranch[]
  onSaveBranch: (input: {
    branch_id: number
    branch_name: string
    address?: string | null
    phone?: string | null
  }) => Promise<DbBranch>
}) {
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex items-center gap-3 border-b pb-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-gold-deep">
          <MapPin className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-[17px] font-semibold">Branch Locations</h2>
          <p className="text-[13.5px] text-muted-foreground">
            Stored in MySQL <code>branch</code> table · printed on receipts
          </p>
        </div>
      </div>

      <p className="mt-4 flex items-start gap-2 rounded-xl border border-dashed bg-muted/40 p-3 text-[12px] text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-deep" />
        <span>
          Initial addresses (<code>Cabiao, Nueva Ecija, Philippines</code> and{' '}
          <code>Pampanga, Philippines</code>) are general placeholders. Replace
          them with your verified street addresses and store phone numbers
          whenever ready.
        </span>
      </p>

      <div className="mt-4 space-y-4">
        {branches.map((branch) => (
          <BranchLocationCard
            key={`${branch.branch_id}-${branch.branch_name}-${branch.address ?? ''}-${branch.phone ?? ''}`}
            branch={branch}
            onSaveBranch={onSaveBranch}
          />
        ))}
      </div>
    </section>
  )
}

function BranchLocationCard({
  branch,
  onSaveBranch,
}: {
  branch: DbBranch
  onSaveBranch: (input: {
    branch_id: number
    branch_name: string
    address?: string | null
    phone?: string | null
  }) => Promise<DbBranch>
}) {
  const [branchName, setBranchName] = useState(branch.branch_name)
  const [address, setAddress] = useState(branch.address ?? '')
  const [phone, setPhone] = useState(branch.phone ?? '')
  const [saving, setSaving] = useState(false)

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!branchName.trim()) {
      toast.error('Branch name is required.')
      return
    }
    setSaving(true)
    try {
      await onSaveBranch({
        branch_id: branch.branch_id,
        branch_name: branchName.trim(),
        address: address.trim() || null,
        phone: phone.trim() || null,
      })
      toast.success(`Updated ${branchName.trim()} location details in MySQL.`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to save branch details.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="space-y-3 rounded-xl border bg-muted/20 p-3.5"
      noValidate
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] font-bold text-primary-deep">
          Code: {branch.branch_code}
        </span>
        <span className="rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-semibold text-success">
          Active
        </span>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`branch-name-${branch.branch_id}`}>Branch name *</Label>
        <Input
          id={`branch-name-${branch.branch_id}`}
          value={branchName}
          onChange={(e) => setBranchName(e.target.value)}
          maxLength={80}
          required
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`branch-addr-${branch.branch_id}`}>
          Address (appears on printed receipts)
        </Label>
        <Input
          id={`branch-addr-${branch.branch_id}`}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          maxLength={255}
          placeholder="Street / Barangay / Municipality"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`branch-phone-${branch.branch_id}`}>
          Phone number (optional)
        </Label>
        <Input
          id={`branch-phone-${branch.branch_id}`}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          maxLength={30}
          placeholder="e.g. +63 917 000 0000"
        />
      </div>
      <Button type="submit" size="sm" disabled={saving}>
        {saving ? <Loader2 className="animate-spin" /> : <Check />}
        Save {branch.branch_code} details
      </Button>
    </form>
  )
}
