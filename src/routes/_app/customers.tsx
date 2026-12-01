import { useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  Calendar,
  Download,
  Eye,
  Loader2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  PageHeader,
  PaginationBar,
  StatTile,
} from '@/components/sweetsync/parts'
import { downloadCsv } from '@/lib/csv'
import type { DbVendor } from '@/lib/fixtures'
import { formatDate, initials } from '@/lib/format'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/_app/customers')({
  head: () => ({ meta: [{ title: 'Vendors · SweetSync' }] }),
  component: VendorsPage,
})

type ContactFilter = 'all' | 'with_phone' | 'with_email'
const VENDORS_PAGE_SIZE = 10

function VendorsPage() {
  const { vendors, user, saveVendor, deleteVendor } = useSweetSync()
  const [query, setQuery] = useState('')
  const [contactFilter, setContactFilter] = useState<ContactFilter>('all')
  const [page, setPage] = useState(1)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<DbVendor | null>(null)
  const [viewing, setViewing] = useState<DbVendor | null>(null)
  const [deleting, setDeleting] = useState<DbVendor | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const isOwner = user?.role === 'owner'

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return vendors.filter((v) => {
      if (contactFilter === 'with_phone' && !v.phone) return false
      if (contactFilter === 'with_email' && !v.email) return false
      if (!q) return true
      const fullName = `${v.first_name} ${v.last_name}`.toLowerCase()
      return (
        fullName.includes(q) ||
        (v.phone ?? '').toLowerCase().includes(q) ||
        (v.email ?? '').toLowerCase().includes(q) ||
        (v.address ?? '').toLowerCase().includes(q)
      )
    })
  }, [vendors, query, contactFilter])

  const withPhone = vendors.filter((v) => Boolean(v.phone)).length
  const withEmail = vendors.filter((v) => Boolean(v.email)).length
  const pageCount = Math.max(1, Math.ceil(filtered.length / VENDORS_PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const visibleVendors = filtered.slice(
    (safePage - 1) * VENDORS_PAGE_SIZE,
    safePage * VENDORS_PAGE_SIZE,
  )

  const exportVendorsCsv = () => {
    downloadCsv(
      `sweetsync-vendors-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Vendor ID', 'First Name', 'Last Name / Company', 'Phone', 'Email', 'Address', 'Date Registered'],
      filtered.map((v) => [
        v.vendor_id,
        v.first_name,
        v.last_name,
        v.phone ?? '',
        v.email ?? '',
        v.address ?? '',
        v.date_registered,
      ]),
    )
    toast.success(`Exported ${filtered.length} suppliers to CSV.`)
  }

  const openAdd = () => {
    setEditing(null)
    setFormOpen(true)
  }

  const openEdit = (vendor: DbVendor) => {
    setEditing(vendor)
    setFormOpen(true)
  }

  const confirmDelete = async () => {
    if (!deleting) return
    setDeleteBusy(true)
    try {
      await deleteVendor(deleting.vendor_id)
      toast.success(
        `Vendor ${deleting.first_name} ${deleting.last_name} deleted.`,
      )
      setDeleting(null)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to delete vendor.',
      )
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Catalog · Suppliers"
        title="Vendor Management"
        description="Directory of approved ingredient, packaging, and raw-material suppliers for Aying's Homemade Pastillas."
        actions={
          <>
            <Button
              variant="outline"
              onClick={exportVendorsCsv}
              disabled={filtered.length === 0}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
            {isOwner ? (
              <Button onClick={openAdd}>
                <Plus /> Add New Vendor
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <StatTile
          label="Total registered suppliers"
          value={String(vendors.length)}
          hint="Active in MySQL vendor table"
          icon={Truck}
        />
        <StatTile
          label="With phone contact"
          value={String(withPhone)}
          hint="Direct call / SMS contact listed"
          icon={Phone}
          tone="gold"
        />
        <StatTile
          label="With email address"
          value={String(withEmail)}
          hint="Unique supplier email on file"
          icon={Mail}
          tone="success"
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-col gap-2.5 border-b p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div className="relative min-w-0 flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder="Search name, phone, email, or address…"
              aria-label="Search vendors"
              className="w-full pl-10"
            />
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto sm:gap-2.5">
            <Select
              value={contactFilter}
              onValueChange={(val) => {
                setContactFilter(val as ContactFilter)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 sm:w-48"
                aria-label="Filter vendors"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All suppliers</SelectItem>
                <SelectItem value="with_phone">Has phone number</SelectItem>
                <SelectItem value="with_email">Has email address</SelectItem>
              </SelectContent>
            </Select>
            {(query || contactFilter !== 'all') && (
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  setQuery('')
                  setContactFilter('all')
                  setPage(1)
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Truck className="mx-auto h-9 w-9 text-muted-foreground/60" />
            <p className="mt-3 text-[16px] font-semibold">
              {vendors.length === 0
                ? 'No supplier vendors registered yet'
                : 'No suppliers match your search'}
            </p>
            <p className="mt-1 text-[14px] text-muted-foreground">
              {vendors.length === 0
                ? 'Add your milk, sugar, wrapper, and jar suppliers to keep their contact details and registration dates on hand.'
                : 'Try clearing the search query or contact filter.'}
            </p>
            {vendors.length === 0 && isOwner ? (
              <Button onClick={openAdd} className="mt-5">
                <Plus /> Add First Supplier Vendor
              </Button>
            ) : null}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Supplier / Vendor</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="hidden md:table-cell">Email</TableHead>
                <TableHead className="hidden lg:table-cell">Address</TableHead>
                <TableHead className="hidden sm:table-cell">
                  Registered
                </TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleVendors.map((vendor) => {
                const fullName = `${vendor.first_name} ${vendor.last_name}`
                return (
                  <TableRow key={vendor.vendor_id}>
                    <TableCell className="pl-5">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[13px] font-bold text-primary">
                          {initials(fullName)}
                        </span>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setViewing(vendor)}
                            className="truncate text-left text-[15px] font-semibold text-foreground hover:text-primary hover:underline"
                          >
                            {fullName}
                          </button>
                          <p className="text-[12.5px] text-muted-foreground">
                            Vendor ID #{vendor.vendor_id}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {vendor.phone ? (
                        <span className="tabular font-medium">
                          {vendor.phone}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {vendor.email ? (
                        <span>{vendor.email}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-[260px] truncate lg:table-cell">
                      {vendor.address || (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {formatDate(vendor.date_registered)}
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`View profile for ${fullName}`}
                          onClick={() => setViewing(vendor)}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                        {isOwner ? (
                          <>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit ${fullName}`}
                              onClick={() => openEdit(vendor)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Delete ${fullName}`}
                              className="text-destructive hover:text-destructive"
                              onClick={() => setDeleting(vendor)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        <PaginationBar
          page={safePage}
          pageCount={pageCount}
          totalItems={filtered.length}
          pageSize={VENDORS_PAGE_SIZE}
          itemLabel="suppliers"
          onPageChange={setPage}
        />
      </div>

      <VendorFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        vendor={editing}
        onSave={async (input) => {
          const saved = await saveVendor(input)
          toast.success(
            input.vendor_id
              ? `Updated supplier ${saved.first_name} ${saved.last_name}.`
              : `Added supplier ${saved.first_name} ${saved.last_name}.`,
          )
        }}
      />

      <VendorProfileDialog
        vendor={viewing}
        isOwner={isOwner}
        onClose={() => setViewing(null)}
        onEdit={(v) => {
          setViewing(null)
          openEdit(v)
        }}
      />

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete supplier vendor?</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently remove{' '}
              <span className="font-semibold text-foreground">
                {deleting
                  ? `${deleting.first_name} ${deleting.last_name}`
                  : ''}
              </span>{' '}
              (ID #{deleting?.vendor_id})? Deletion is blocked if the vendor is
              referenced by any database record.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={deleteBusy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteBusy}
              onClick={confirmDelete}
            >
              {deleteBusy ? <Loader2 className="animate-spin" /> : <Trash2 />}
              Delete vendor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function VendorFormDialog({
  open,
  onOpenChange,
  vendor,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  vendor: DbVendor | null
  onSave: (input: {
    vendor_id?: number | null
    first_name: string
    last_name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    date_registered?: string
    expected_version?: string
  }) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-[620px] sm:max-w-[620px]">
        <DialogHeader>
          <DialogTitle>
            {vendor ? 'Edit Supplier Vendor' : 'Add New Supplier Vendor'}
          </DialogTitle>
          <DialogDescription>
            Suppliers provide raw materials or goods to Aying&apos;s Homemade
            Pastillas. They are stored in the MySQL <code>vendor</code> table.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <VendorFormBody
            key={vendor?.vendor_id ?? 'new'}
            vendor={vendor}
            onOpenChange={onOpenChange}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function VendorFormBody({
  vendor,
  onOpenChange,
  onSave,
}: {
  vendor: DbVendor | null
  onOpenChange: (open: boolean) => void
  onSave: (input: {
    vendor_id?: number | null
    first_name: string
    last_name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    date_registered?: string
    expected_version?: string
  }) => Promise<void>
}) {
  const [firstName, setFirstName] = useState(vendor?.first_name ?? '')
  const [lastName, setLastName] = useState(vendor?.last_name ?? '')
  const [phone, setPhone] = useState(vendor?.phone ?? '')
  const [email, setEmail] = useState(vendor?.email ?? '')
  const [address, setAddress] = useState(vendor?.address ?? '')
  const [dateRegistered, setDateRegistered] = useState(
    () => vendor?.date_registered ?? new Date().toISOString().slice(0, 10),
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError(null)
    if (!firstName.trim() || !lastName.trim()) {
      setError('Both first name and last name are required.')
      return
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    submittingRef.current = true
    setSaving(true)
    try {
      await onSave({
        vendor_id: vendor?.vendor_id ?? null,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        phone: phone.trim() || null,
        email: email.trim() || null,
        address: address.trim() || null,
        date_registered: dateRegistered,
        expected_version: vendor?.version_token,
      })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save vendor.')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="vendor-first">First name *</Label>
              <Input
                id="vendor-first"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                maxLength={100}
                required
                placeholder="e.g. Danilo"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vendor-last">Last name / Company *</Label>
              <Input
                id="vendor-last"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                maxLength={100}
                required
                placeholder="e.g. Carabao Dairy Farm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="vendor-phone">Phone number</Label>
              <Input
                id="vendor-phone"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={30}
                placeholder="09XX XXX XXXX"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vendor-email">Email address (unique)</Label>
              <Input
                id="vendor-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={100}
                placeholder="supplier@example.com"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vendor-address">Supplier address</Label>
            <Input
              id="vendor-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              maxLength={255}
              placeholder="Barangay, Municipality, Province"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="vendor-date">Date registered *</Label>
            <Input
              id="vendor-date"
              type="date"
              value={dateRegistered}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setDateRegistered(e.target.value)}
              required
            />
          </div>

          {error ? (
            <p className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-[13.5px] font-medium text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              {vendor ? 'Save changes' : 'Create vendor'}
            </Button>
          </DialogFooter>
        </form>
  )
}

function VendorProfileDialog({
  vendor,
  isOwner,
  onClose,
  onEdit,
}: {
  vendor: DbVendor | null
  isOwner: boolean
  onClose: () => void
  onEdit: (vendor: DbVendor) => void
}) {
  if (!vendor) return null
  const fullName = `${vendor.first_name} ${vendor.last_name}`
  return (
    <Dialog open={Boolean(vendor)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Supplier Profile</DialogTitle>
          <DialogDescription>
            Registered vendor record from the SweetSync database.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-center gap-4 rounded-xl border bg-muted/40 p-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-[18px] font-bold text-primary-foreground">
              {initials(fullName)}
            </span>
            <div className="min-w-0">
              <p className="text-[18px] font-bold leading-snug">{fullName}</p>
              <p className="text-[13px] text-muted-foreground">
                Supplier ID #{vendor.vendor_id}
              </p>
            </div>
          </div>

          <dl className="divide-y rounded-xl border text-[14px]">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Phone className="h-4 w-4" /> Phone
              </dt>
              <dd className="font-medium">
                {vendor.phone || 'Not provided'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Mail className="h-4 w-4" /> Email
              </dt>
              <dd className="font-medium">
                {vendor.email || 'Not provided'}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 px-4 py-3">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <MapPin className="h-4 w-4" /> Address
              </dt>
              <dd className="text-right font-medium">
                {vendor.address || 'Not provided'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="flex items-center gap-2 text-muted-foreground">
                <Calendar className="h-4 w-4" /> Date registered
              </dt>
              <dd className="font-medium">
                {formatDate(vendor.date_registered)}
              </dd>
            </div>
          </dl>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {isOwner ? (
            <Button onClick={() => onEdit(vendor)}>
              <Pencil /> Edit vendor
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
