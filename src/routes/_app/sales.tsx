import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  Ban,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  MoreHorizontal,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Switch } from '@/components/ui/switch'
import {
  PageHeader,
  PaginationBar,
  StatusBadge,
} from '@/components/sweetsync/parts'
import { ReceiptDialog } from '@/components/sweetsync/receipt'
import { api } from '@/lib/api'
import { downloadCsv } from '@/lib/csv'
import {
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  XENDIT_STATUS_LABELS,
  type DbPaymentMethod,
  type DbSale,
  type DbSaleStatus,
  type DbXenditSession,
} from '@/lib/fixtures'
import { formatDate, formatPeso, formatTime } from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/sales')({
  head: () => ({ meta: [{ title: 'Sales History · SweetSync' }] }),
  component: SalesHistoryPage,
})

type PeriodFilter = 'all' | 'today' | 'week' | 'month'

const PERIODS: { value: PeriodFilter; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
]

const PAGE_SIZE = 12

function SalesHistoryPage() {
  const {
    sales,
    user,
    settings,
    xenditEnabled,
    branchEnabled,
    activeBranchId,
    updateSaleStatus,
    startXenditCheckout,
    verifyXenditCheckout,
  } = useSweetSync()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | DbSaleStatus>('all')
  const [method, setMethod] = useState<'all' | DbPaymentMethod>('all')
  const [period, setPeriod] = useState<PeriodFilter>('month')
  const [page, setPage] = useState(1)
  const [receipt, setReceipt] = useState<DbSale | null>(null)
  const [voidTarget, setVoidTarget] = useState<DbSale | null>(null)
  const [voidBusy, setVoidBusy] = useState(false)
  const [xenditBusyId, setXenditBusyId] = useState<number | null>(null)
  const [showArchivedTest, setShowArchivedTest] = useState(false)
  const [archivedSales, setArchivedSales] = useState<DbSale[]>([])
  const [archivedLoading, setArchivedLoading] = useState(false)
  const [archivedError, setArchivedError] = useState<string | null>(null)
  const isOwner = user?.role === 'owner'
  const showBranchColumn = branchEnabled && activeBranchId === 'all'

  const filtered = useMemo(() => {
    const now = new Date()
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    if (period === 'week') start.setDate(start.getDate() - 6)
    if (period === 'month') start.setDate(start.getDate() - 29)
    const q = query.trim().toLowerCase()
    return sales.filter((sale) => {
      if (period !== 'all' && new Date(sale.sale_date) < start) return false
      if (status !== 'all' && sale.sale_status !== status) return false
      if (method !== 'all' && sale.payment_method !== method) return false
      if (!q) return true
      return (
        sale.receipt_no.toLowerCase().includes(q) ||
        sale.employee_name.toLowerCase().includes(q) ||
        (sale.branch_name ?? '').toLowerCase().includes(q) ||
        (sale.branch_code ?? '').toLowerCase().includes(q) ||
        (sale.reference_no ?? '').toLowerCase().includes(q) ||
        (sale.xendit_session?.reference_id ?? '').toLowerCase().includes(q) ||
        (sale.xendit_session?.payment_session_id ?? '').toLowerCase().includes(q) ||
        (sale.xendit_session?.payment_channel ?? '').toLowerCase().includes(q) ||
        sale.items.some(
          (item) =>
            item.product_name.toLowerCase().includes(q) ||
            item.variant_name.toLowerCase().includes(q) ||
            item.sku.toLowerCase().includes(q),
        )
      )
    })
  }, [sales, query, status, method, period])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const rows = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  )

  const completedSales = filtered.filter((s) => s.sale_status === 'completed')
  const completedTotal = completedSales.reduce((sum, s) => sum + s.total_due, 0)
  const draftTotal = filtered
    .filter((s) => s.sale_status === 'draft')
    .reduce((sum, s) => sum + s.total_due, 0)

  const hasFilters =
    query !== '' || status !== 'all' || method !== 'all' || period !== 'month'

  const resetFilters = () => {
    setQuery('')
    setStatus('all')
    setMethod('all')
    setPeriod('month')
    setPage(1)
  }

  const changeStatus = async (sale: DbSale, next: DbSaleStatus) => {
    try {
      await updateSaleStatus(sale.sale_id, next, sale.payment_method)
      const messages: Record<DbSaleStatus, string> = {
        completed: `${sale.receipt_no} completed · stock deducted`,
        draft: `${sale.receipt_no} marked as draft`,
        voided: `${sale.receipt_no} voided · stock returned to inventory`,
      }
      toast.success(messages[next])
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to update sale status.',
      )
    }
  }

  const confirmVoid = async () => {
    if (!voidTarget) return
    setVoidBusy(true)
    try {
      await changeStatus(voidTarget, 'voided')
      setVoidTarget(null)
    } finally {
      setVoidBusy(false)
    }
  }

  const handleVerifyXendit = async (sale: DbSale) => {
    if (!sale.xendit_session || xenditBusyId !== null) return
    setXenditBusyId(sale.sale_id)
    try {
      const res = await verifyXenditCheckout({
        sale_id: sale.sale_id,
        reference_id: sale.xendit_session.reference_id,
      })
      if (res.session.session_status === 'COMPLETED' && res.sale) {
        toast.success(`Xendit payment confirmed · ${res.sale.receipt_no}`, {
          description: 'Sale completed and inventory deducted.',
        })
        setReceipt(res.sale)
      } else if (res.session.session_status === 'ACTIVE') {
        toast.info(`${sale.receipt_no} is still pending payment on Xendit.`)
      } else {
        toast.warning(
          `${sale.receipt_no} · Xendit status: ${XENDIT_STATUS_LABELS[res.session.session_status]}`,
        )
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Unable to verify Xendit payment status.',
      )
    } finally {
      setXenditBusyId(null)
    }
  }

  const handleRetryXendit = async (sale: DbSale) => {
    if (xenditBusyId !== null) return
    setXenditBusyId(sale.sale_id)
    try {
      const res = await startXenditCheckout({
        retry_sale_id: sale.sale_id,
        allow_override: isOwner,
      })
      toast.success(`Opening Xendit checkout for ${sale.receipt_no}…`)
      window.location.assign(res.payment_link_url)
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Unable to start Xendit retry checkout.',
      )
      setXenditBusyId(null)
    }
  }

  const fetchArchivedTestSales = async () => {
    setArchivedLoading(true)
    setArchivedError(null)
    try {
      const res = await api.sales({ branch_id: 'all', test_data: 'only' })
      setArchivedSales(res.sales)
    } catch (err) {
      setArchivedError(
        err instanceof Error
          ? err.message
          : 'Unable to load archived test sales.',
      )
    } finally {
      setArchivedLoading(false)
    }
  }

  const toggleArchivedViewer = (checked: boolean) => {
    setShowArchivedTest(checked)
    if (checked) {
      void fetchArchivedTestSales()
    }
  }

  const exportCsv = () => {
    downloadCsv(
      `sweetsync-sales-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Receipt No.',
        'Date',
        ...(branchEnabled ? ['Branch'] : []),
        'Transaction Type',
        'Items',
        'Payment Method',
        'Status',
        'Subtotal',
        'Discount',
        'Total Due',
        'Reference / Note',
        'Recorded By',
      ],
      filtered.map((sale) => [
        sale.receipt_no,
        new Date(sale.sale_date).toLocaleString('en-PH'),
        ...(branchEnabled
          ? [sale.branch_name ?? sale.branch_code ?? 'Unassigned']
          : []),
        'Walk-in customer',
        sale.items
          .map(
            (item) =>
              `${item.qty}x ${item.product_name} (${item.variant_name})`,
          )
          .join('; '),
        PAYMENT_METHOD_LABELS[sale.payment_method] ?? sale.payment_method,
        SALE_STATUS_LABELS[sale.sale_status],
        sale.subtotal.toFixed(2),
        sale.discount.toFixed(2),
        sale.total_due.toFixed(2),
        sale.reference_no ?? '',
        sale.employee_name,
      ]),
    )
    toast.success(`Exported ${filtered.length} sales records to CSV.`)
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Counter"
        title="Sales History"
        actions={
          <>
            <Button
              variant="outline"
              onClick={exportCsv}
              disabled={!filtered.length}
            >
              <Download /> Export CSV
            </Button>
            <Button asChild>
              <Link to="/sale/new">
                <Plus /> Record New Sale
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <Summary
          label="Completed sales"
          value={formatPeso(completedTotal)}
          hint={`${completedSales.length} completed receipt${completedSales.length === 1 ? '' : 's'}`}
        />
        <Summary
          label="Draft / Pending"
          value={formatPeso(draftTotal)}
          hint="Awaiting completion"
        />
        <Summary
          label="Matching receipts"
          value={String(filtered.length)}
          hint="In current filter range"
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-col gap-2.5 border-b p-3.5 sm:p-4 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder="Search receipt, item, SKU, or cashier…"
              aria-label="Search transactions"
              className="w-full pl-10"
            />
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:w-auto lg:items-center">
            <Select
              value={period}
              onValueChange={(value) => {
                setPeriod(value as PeriodFilter)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 lg:w-40"
                aria-label="Period"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value as typeof status)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 lg:w-44"
                aria-label="Sale status"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="completed">Completed</SelectItem>
                <SelectItem value="draft">Draft / Pending</SelectItem>
                <SelectItem value="voided">Voided</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={method}
              onValueChange={(value) => {
                setMethod(value as typeof method)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 lg:w-44"
                aria-label="Payment method"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All payment methods</SelectItem>
                {(
                  Object.keys(PAYMENT_METHOD_LABELS) as DbPaymentMethod[]
                ).map((m) => (
                  <SelectItem key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="self-start lg:self-auto"
            >
              Clear filters
            </Button>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-[16px] font-semibold">
              No sales transactions match these filters.
            </p>
            <p className="mt-1 text-[14px] text-muted-foreground">
              Record a new sale at the counter or clear your search filters.
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Receipt</TableHead>
                <TableHead>Cashier</TableHead>
                <TableHead className="hidden md:table-cell">Items</TableHead>
                <TableHead className="hidden sm:table-cell">Payment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total Due</TableHead>
                <TableHead className="w-12 pr-5">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((sale) => (
                <TableRow key={sale.sale_id}>
                  <TableCell className="pl-5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setReceipt(sale)}
                        className="text-left text-[15px] font-bold text-primary-deep hover:underline"
                      >
                        {sale.receipt_no}
                      </button>
                      {showBranchColumn && sale.branch_code ? (
                        <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-foreground">
                          {sale.branch_code}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[12.5px] text-muted-foreground">
                      {formatDate(sale.sale_date)} · {formatTime(sale.sale_date)}
                    </p>
                  </TableCell>
                  <TableCell>
                    <p className="font-semibold">Walk-in counter</p>
                    <p className="text-[12.5px] text-muted-foreground">
                      Cashier: {sale.employee_name}
                    </p>
                  </TableCell>
                  <TableCell className="hidden max-w-[300px] md:table-cell">
                    <p className="truncate text-muted-foreground">
                      {sale.items
                        .map(
                          (item) =>
                            `${item.qty}× ${item.product_name} (${item.variant_name})`,
                        )
                        .join(', ')}
                    </p>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span className="font-medium">
                      {PAYMENT_METHOD_LABELS[sale.payment_method] ??
                        sale.payment_method}
                    </span>
                    {sale.reference_no ? (
                      <p className="truncate text-[12px] text-muted-foreground">
                        {sale.reference_no}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge status={sale.sale_status} />
                      {sale.xendit_session ? (
                        <XenditStatusPill session={sale.xendit_session} />
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="tabular text-right text-[15px] font-bold">
                    {formatPeso(sale.total_due)}
                    {sale.discount > 0 ? (
                      <p className="text-[11.5px] font-normal text-success">
                        -{formatPeso(sale.discount)} disc.
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="pr-5">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={xenditBusyId === sale.sale_id}
                          aria-label={`Actions for ${sale.receipt_no}`}
                        >
                          {xenditBusyId === sale.sale_id ? (
                            <Loader2 className="animate-spin" />
                          ) : (
                            <MoreHorizontal />
                          )}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setReceipt(sale)}>
                          <ReceiptText /> View &amp; print receipt
                        </DropdownMenuItem>
                        {!sale.is_test_data &&
                        sale.sale_status === 'draft' &&
                        sale.xendit_session ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => void handleVerifyXendit(sale)}
                            >
                              <RefreshCw /> Verify Xendit payment
                            </DropdownMenuItem>
                            {sale.xendit_session.session_status === 'ACTIVE' &&
                            sale.xendit_session.payment_link_url ? (
                              <DropdownMenuItem
                                onSelect={() => {
                                  const url =
                                    sale.xendit_session?.payment_link_url
                                  if (url) window.location.assign(url)
                                }}
                              >
                                <ExternalLink /> Continue Xendit checkout
                              </DropdownMenuItem>
                            ) : null}
                            {xenditEnabled &&
                            sale.xendit_session.session_status !==
                              'COMPLETED' ? (
                              <DropdownMenuItem
                                onSelect={() => void handleRetryXendit(sale)}
                              >
                                <Sparkles /> Retry with Xendit
                              </DropdownMenuItem>
                            ) : null}
                          </>
                        ) : null}
                        {!sale.is_test_data && sale.sale_status === 'draft' ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => changeStatus(sale, 'completed')}
                            >
                              <CheckCircle2 /> Complete &amp; deduct stock
                            </DropdownMenuItem>
                          </>
                        ) : null}
                        {isOwner &&
                        !sale.is_test_data &&
                        sale.sale_status !== 'voided' ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() => setVoidTarget(sale)}
                              className="text-destructive focus:text-destructive"
                            >
                              <Ban /> Void sale (returns stock)
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <PaginationBar
          page={currentPage}
          pageCount={pageCount}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          itemLabel="sales"
          onPageChange={setPage}
        />
      </div>

      {isOwner && branchEnabled ? (
        <section
          aria-label="Archived and test sales viewer"
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-3">
            <div>
              <p className="text-[13.5px] font-semibold">
                Archived &amp; Xendit Test Sales (Owner Read-Only)
              </p>
              <p className="text-[12px] text-muted-foreground">
                Off by default. Preserved historical test sales and Xendit Test
                Mode demos never count toward live KPIs, stock, or reports.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {showArchivedTest ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={archivedLoading}
                  onClick={() => void fetchArchivedTestSales()}
                >
                  {archivedLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Refresh
                </Button>
              ) : null}
              <label className="flex items-center gap-2 text-[13px] font-medium">
                <Switch
                  checked={showArchivedTest}
                  onCheckedChange={toggleArchivedViewer}
                />
                View archived test sales
              </label>
            </div>
          </div>

          {showArchivedTest ? (
            <div className="overflow-hidden rounded-xl border border-warning/35 bg-card">
              <div className="border-b border-warning/25 bg-warning-soft/40 px-4 py-3 text-[12.5px] text-muted-foreground">
                <span className="font-semibold text-foreground">
                  Read-only archive ({archivedSales.length} record
                  {archivedSales.length === 1 ? '' : 's'}):
                </span>{' '}
                Status updates and voiding are disabled on archived/test rows.
              </div>
              {archivedLoading ? (
                <div className="flex items-center justify-center gap-2 px-6 py-10 text-[13.5px] text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading archived
                  test sales…
                </div>
              ) : archivedError ? (
                <div className="px-6 py-8 text-center text-[13.5px] text-destructive">
                  {archivedError}
                </div>
              ) : archivedSales.length === 0 ? (
                <div className="px-6 py-10 text-center text-[13.5px] text-muted-foreground">
                  No archived or Xendit test sales recorded.
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Receipt</TableHead>
                      <TableHead>Branch / Classification</TableHead>
                      <TableHead className="hidden md:table-cell">
                        Cashier &amp; Items
                      </TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Total Due</TableHead>
                      <TableHead className="pr-5 text-right">Receipt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {archivedSales.map((sale) => (
                      <TableRow key={`arch-${sale.sale_id}`}>
                        <TableCell className="pl-5">
                          <span className="font-bold text-foreground">
                            {sale.receipt_no}
                          </span>
                          <p className="text-[12px] text-muted-foreground">
                            {formatDate(sale.sale_date)} ·{' '}
                            {formatTime(sale.sale_date)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex rounded-full border border-warning/40 bg-warning-soft/50 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                            {sale.branch_name ?? 'Unassigned · Legacy Test'}
                          </span>
                        </TableCell>
                        <TableCell className="hidden max-w-[320px] md:table-cell">
                          <p className="text-[12.5px] font-medium">
                            {sale.employee_name} ·{' '}
                            {PAYMENT_METHOD_LABELS[sale.payment_method] ??
                              sale.payment_method}
                          </p>
                          <p className="truncate text-[12px] text-muted-foreground">
                            {sale.items
                              .map(
                                (item) =>
                                  `${item.qty}× ${item.product_name} (${item.variant_name})`,
                              )
                              .join(', ')}
                          </p>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={sale.sale_status} />
                            {sale.xendit_session ? (
                              <XenditStatusPill session={sale.xendit_session} />
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="tabular text-right font-bold">
                          {formatPeso(sale.total_due)}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setReceipt(sale)}
                          >
                            <ReceiptText className="h-3.5 w-3.5" /> View
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      <ReceiptDialog
        sale={receipt}
        settings={settings}
        onClose={() => setReceipt(null)}
      />

      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => !open && !voidBusy && setVoidTarget(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Void receipt {voidTarget?.receipt_no}?</DialogTitle>
            <DialogDescription>
              Voiding{' '}
              <span className="font-semibold text-foreground">
                {voidTarget?.receipt_no} (
                {voidTarget ? formatPeso(voidTarget.total_due) : ''})
                {voidTarget?.branch_name ? ` at ${voidTarget.branch_name}` : ''}
              </span>{' '}
              marks this sale as voided and automatically writes return stock
              movements to restore deducted inventory in MySQL. This action is
              recorded in the audit log.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={voidBusy}
              onClick={() => setVoidTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={voidBusy}
              onClick={() => void confirmVoid()}
            >
              {voidBusy ? <Loader2 className="animate-spin" /> : <Ban />}
              Confirm void sale
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function XenditStatusPill({ session }: { session: DbXenditSession }) {
  const tone =
    session.session_status === 'COMPLETED'
      ? 'border-success/35 bg-success/10 text-success'
      : session.session_status === 'ACTIVE'
        ? 'border-gold/60 bg-accent text-gold-deep'
        : session.session_status === 'FAILED'
          ? 'border-destructive/35 bg-destructive/10 text-destructive'
          : 'border-border bg-muted text-muted-foreground'

  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold',
        tone,
      )}
      title={session.failure_reason ?? session.reference_id}
    >
      <Sparkles className="h-3 w-3 shrink-0" />
      <span className="truncate">
        {XENDIT_STATUS_LABELS[session.session_status]}
        {session.payment_channel ? ` · ${session.payment_channel}` : ''}
      </span>
    </span>
  )
}

function Summary({
  label,
  value,
  hint,
  className,
}: {
  label: string
  value: string
  hint: string
  className?: string
}) {
  return (
    <div
      className={`min-w-0 rounded-xl border bg-card p-3.5 sm:p-5 ${className ?? ''}`}
    >
      <p className="truncate text-[12px] font-medium text-muted-foreground sm:text-[13.5px]">
        {label}
      </p>
      <p className="tabular mt-1.5 truncate text-[19px] font-bold sm:mt-2 sm:text-[24px] lg:text-[26px]">
        {value}
      </p>
      <p className="mt-1 line-clamp-1 text-[11.5px] text-muted-foreground sm:text-[13px]">
        {hint}
      </p>
    </div>
  )
}
