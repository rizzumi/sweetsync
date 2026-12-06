import { useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  BarChart3,
  Boxes,
  Building2,
  Calendar,
  Download,
  Package,
  Printer,
  Receipt,
  TrendingUp,
  Wallet,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { PageHeader, StatTile } from '@/components/sweetsync/parts'
import { downloadCsv } from '@/lib/csv'
import {
  MOVEMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  type DbPaymentMethod,
  type MovementType,
} from '@/lib/fixtures'
import { formatDate, formatPeso, formatPesoShort } from '@/lib/format'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/_app/reports')({
  head: () => ({ meta: [{ title: 'Reports · SweetSync' }] }),
  component: ReportsPage,
})

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom'

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  daily: 'Daily (Today)',
  weekly: 'Weekly (7 Days)',
  monthly: 'Monthly (30 Days)',
  yearly: 'Yearly (365 Days)',
  custom: 'Custom Date Range',
}

function getDateRange(
  period: ReportPeriod,
  customFrom: string,
  customTo: string,
): { start: Date; end: Date } {
  const now = new Date()
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)

  const start = new Date(now)
  start.setHours(0, 0, 0, 0)

  if (period === 'weekly') start.setDate(start.getDate() - 6)
  if (period === 'monthly') start.setDate(start.getDate() - 29)
  if (period === 'yearly') start.setDate(start.getDate() - 364)
  if (period === 'custom') {
    if (customFrom) {
      const f = new Date(`${customFrom}T00:00:00`)
      if (!Number.isNaN(f.getTime())) start.setTime(f.getTime())
    }
    if (customTo) {
      const t = new Date(`${customTo}T23:59:59.999`)
      if (!Number.isNaN(t.getTime())) end.setTime(t.getTime())
    }
  }
  return { start, end }
}

function ReportsPage() {
  const {
    user,
    branchEnabled,
    branches,
    activeBranchId,
    activeBranch,
    sales,
    movements,
    variants,
    settings,
    getVariantThreshold,
  } = useSweetSync()
  const [period, setPeriod] = useState<ReportPeriod>('monthly')
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date()
    d.setDate(d.getDate() - 29)
    return d.toISOString().slice(0, 10)
  })
  const [customTo, setCustomTo] = useState(() =>
    new Date().toISOString().slice(0, 10),
  )

  const branchScopeLabel = branchEnabled
    ? user?.role === 'owner'
      ? activeBranchId === 'all'
        ? 'All Branches'
        : (activeBranch?.branch_name ?? 'Selected Branch')
      : (user?.branchName ?? 'Assigned Branch')
    : settings.name
  const branchFileSlug = branchEnabled
    ? user?.role === 'owner'
      ? activeBranchId === 'all'
        ? 'all-branches'
        : (activeBranch?.branch_code?.toLowerCase() ?? 'branch')
      : (user?.branchCode?.toLowerCase() ?? 'branch')
    : 'all'
  const showBranchComparison =
    branchEnabled &&
    user?.role === 'owner' &&
    activeBranchId === 'all' &&
    branches.length > 0

  const { start, end } = useMemo(
    () => getDateRange(period, customFrom, customTo),
    [period, customFrom, customTo],
  )

  const salesInPeriod = useMemo(
    () =>
      sales.filter((s) => {
        const t = new Date(s.sale_date).getTime()
        return t >= start.getTime() && t <= end.getTime()
      }),
    [sales, start, end],
  )

  const completedSales = useMemo(
    () => salesInPeriod.filter((s) => s.sale_status === 'completed'),
    [salesInPeriod],
  )

  const movementsInPeriod = useMemo(
    () =>
      movements.filter((m) => {
        const t = new Date(m.movement_date).getTime()
        return t >= start.getTime() && t <= end.getTime()
      }),
    [movements, start, end],
  )

  const totalRevenue = completedSales.reduce((sum, s) => sum + s.total_due, 0)
  const totalDiscounts = completedSales.reduce((sum, s) => sum + s.discount, 0)
  const totalUnitsSold = completedSales.reduce(
    (sum, s) => sum + s.items.reduce((n, i) => n + i.qty, 0),
    0,
  )
  const avgTransaction = completedSales.length
    ? totalRevenue / completedSales.length
    : 0

  const productContribution = useMemo(() => {
    const map = new Map<
      number,
      {
        variantId: number
        sku: string
        productName: string
        variantName: string
        qtySold: number
        revenue: number
      }
    >()
    for (const sale of completedSales) {
      for (const item of sale.items) {
        const curr = map.get(item.variant_id) ?? {
          variantId: item.variant_id,
          sku: item.sku,
          productName: item.product_name,
          variantName: item.variant_name,
          qtySold: 0,
          revenue: 0,
        }
        curr.qtySold += item.qty
        curr.revenue += item.qty * item.unit_price
        map.set(item.variant_id, curr)
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue)
  }, [completedSales])

  const revenueByMethod = useMemo(() => {
    const methods: DbPaymentMethod[] = [
      'cash',
      'gcash',
      'bank_transfer',
      'card',
      'other',
    ]
    return methods.map((m) => {
      const matching = completedSales.filter((s) => s.payment_method === m)
      return {
        method: m,
        label: PAYMENT_METHOD_LABELS[m],
        count: matching.length,
        total: matching.reduce((sum, s) => sum + s.total_due, 0),
      }
    })
  }, [completedSales])

  const movementBreakdown = useMemo(() => {
    const types: MovementType[] = [
      'opening',
      'production',
      'restock',
      'sale',
      'return',
      'waste',
      'adjustment',
    ]
    return types.map((t) => {
      const matching = movementsInPeriod.filter((m) => m.movement_type === t)
      const netQty = matching.reduce((sum, m) => sum + m.qty_change, 0)
      return {
        type: t,
        label: MOVEMENT_TYPE_LABELS[t],
        events: matching.length,
        netQty,
      }
    })
  }, [movementsInPeriod])

  const dailyBuckets = useMemo(() => {
    const map = new Map<string, { date: string; revenue: number; count: number }>()
    for (const sale of completedSales) {
      const day = sale.sale_date.slice(0, 10)
      const entry = map.get(day) ?? { date: day, revenue: 0, count: 0 }
      entry.revenue += sale.total_due
      entry.count += 1
      map.set(day, entry)
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
  }, [completedSales])

  const branchComparison = useMemo(() => {
    if (!showBranchComparison) return []
    return branches.map((b) => {
      const bSales = completedSales.filter((s) => s.branch_id === b.branch_id)
      const unitsSold = bSales.reduce(
        (sum, s) => sum + s.items.reduce((n, i) => n + i.qty, 0),
        0,
      )
      const grossRevenue = bSales.reduce((sum, s) => sum + s.subtotal, 0)
      const discounts = bSales.reduce((sum, s) => sum + s.discount, 0)
      const netRevenue = bSales.reduce((sum, s) => sum + s.total_due, 0)
      const stockUnits = variants.reduce(
        (sum, v) => sum + (v.branch_stocks?.[b.branch_id] ?? 0),
        0,
      )
      const lowStockSkus = variants.filter(
        (v) =>
          v.is_active &&
          (v.branch_stocks?.[b.branch_id] ?? 0) <=
            getVariantThreshold(v.variant_id),
      ).length
      return {
        branch: b,
        orders: bSales.length,
        unitsSold,
        grossRevenue,
        discounts,
        netRevenue,
        stockUnits,
        lowStockSkus,
      }
    })
  }, [
    showBranchComparison,
    branches,
    completedSales,
    variants,
    getVariantThreshold,
  ])

  const exportProductCsv = () => {
    downloadCsv(
      `sweetsync-product-report-${branchFileSlug}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        ...(branchEnabled ? ['Branch Scope'] : []),
        'SKU',
        'Product Name',
        'Variant',
        'Units Sold',
        'Gross Revenue (PHP)',
        'Revenue Share (%)',
      ],
      productContribution.map((r) => [
        ...(branchEnabled ? [branchScopeLabel] : []),
        r.sku,
        r.productName,
        r.variantName,
        r.qtySold,
        r.revenue.toFixed(2),
        totalRevenue > 0 ? ((r.revenue / totalRevenue) * 100).toFixed(1) : '0.0',
      ]),
    )
  }

  const exportMovementsCsv = () => {
    downloadCsv(
      `sweetsync-inventory-movements-${branchFileSlug}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Date',
        ...(branchEnabled ? ['Branch'] : []),
        'SKU',
        'Product',
        'Variant',
        'Movement Type',
        'Qty Change',
        'Remarks',
        'Employee',
      ],
      movementsInPeriod.map((m) => [
        m.movement_date,
        ...(branchEnabled
          ? [m.branch_name ?? m.branch_code ?? 'Unassigned']
          : []),
        m.sku,
        m.product_name,
        m.variant_name,
        MOVEMENT_TYPE_LABELS[m.movement_type] ?? m.movement_type,
        m.qty_change,
        m.remarks ?? '',
        m.employee_name,
      ]),
    )
  }

  return (
    <div className="printable-report mx-auto max-w-content space-y-6 animate-fade-in-up">
      <div className="hidden border-b pb-3 print:block">
        <p className="text-[18px] font-bold">{settings.name}</p>
        <p className="text-[13px] text-muted-foreground">
          Sales &amp; Inventory Report · Scope: {branchScopeLabel} · Period:{' '}
          {PERIOD_LABELS[period]}
        </p>
      </div>
      <PageHeader
        eyebrow="Insights · Business Analytics"
        title="Sales & Inventory Reports"
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="outline"
              onClick={exportProductCsv}
              disabled={!productContribution.length}
            >
              <Download /> Product CSV
            </Button>
            <Button
              variant="outline"
              onClick={exportMovementsCsv}
              disabled={!movementsInPeriod.length}
            >
              <Download /> Movements CSV
            </Button>
            <Button onClick={() => window.print()}>
              <Printer /> Print Report
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5 sm:p-4 print:hidden lg:flex-row lg:items-center lg:justify-between">
        <Tabs
          value={period}
          onValueChange={(v) => setPeriod(v as ReportPeriod)}
          className="w-full lg:w-auto"
        >
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1 bg-secondary p-1 lg:w-fit">
            {(Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((key) => (
              <TabsTrigger
                key={key}
                value={key}
                className="flex-none px-2.5 py-1.5 text-[12px] sm:px-3.5 sm:text-[13.5px]"
              >
                {PERIOD_LABELS[key]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {period === 'custom' ? (
          <div className="grid w-full grid-cols-[auto_1fr_auto_1fr] items-center gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-2.5">
            <Calendar className="h-4 w-4 shrink-0 text-muted-foreground sm:h-4.5 sm:w-4.5" />
            <Input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="w-full min-w-0 sm:w-40"
              aria-label="Start date"
            />
            <span className="text-[13px] text-muted-foreground">to</span>
            <Input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="w-full min-w-0 sm:w-40"
              aria-label="End date"
            />
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Total net revenue"
          value={formatPesoShort(totalRevenue)}
          hint={`${completedSales.length} completed transaction${completedSales.length === 1 ? '' : 's'}`}
          icon={Wallet}
        />
        <StatTile
          label="Average transaction"
          value={formatPeso(avgTransaction)}
          hint={`Discounts granted: ${formatPeso(totalDiscounts)}`}
          icon={Receipt}
          tone="success"
        />
        <StatTile
          label="Total units sold"
          value={String(totalUnitsSold)}
          hint={`Across ${productContribution.length} active SKU variant${productContribution.length === 1 ? '' : 's'}`}
          icon={Package}
          tone="gold"
        />
          <StatTile
            label="Inventory movements"
            value={String(movementsInPeriod.length)}
            hint={`${variants.reduce((sum, v) => sum + v.stock_qty, 0)} total units currently on hand`}
            icon={Boxes}
          />
        </div>

      {showBranchComparison ? (
        <section className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-4 sm:px-6 sm:py-5">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-5 w-5 text-primary" />
              <div>
                <h2 className="text-[17px] font-semibold">
                  Branch Comparison ({PERIOD_LABELS[period]})
                </h2>
                <p className="text-[13.5px] text-muted-foreground">
                  Side-by-side live revenue and stock metrics for Cabiao and
                  Pampanga (archived/test data excluded)
                </p>
              </div>
            </div>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Branch</TableHead>
                <TableHead className="text-right">Completed Sales</TableHead>
                <TableHead className="text-right">Units Sold</TableHead>
                <TableHead className="hidden text-right sm:table-cell">
                  Gross Revenue
                </TableHead>
                <TableHead className="hidden text-right md:table-cell">
                  Discounts
                </TableHead>
                <TableHead className="text-right">Net Revenue</TableHead>
                <TableHead className="text-right">Live Stock</TableHead>
                <TableHead className="pr-6 text-right">Low Stock SKUs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {branchComparison.map((row) => (
                <TableRow key={row.branch.branch_id}>
                  <TableCell className="pl-6">
                    <p className="font-semibold">{row.branch.branch_name}</p>
                    <p className="text-[12px] text-muted-foreground">
                      {row.branch.branch_code}
                    </p>
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold">
                    {row.orders}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {row.unitsSold}
                  </TableCell>
                  <TableCell className="tabular hidden text-right sm:table-cell">
                    {formatPeso(row.grossRevenue)}
                  </TableCell>
                  <TableCell className="tabular hidden text-right md:table-cell">
                    {formatPeso(row.discounts)}
                  </TableCell>
                  <TableCell className="tabular text-right font-bold text-primary-deep">
                    {formatPeso(row.netRevenue)}
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold">
                    {row.stockUnits} units
                  </TableCell>
                  <TableCell className="tabular pr-6 text-right">
                    {row.lowStockSkus}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1.45fr_1fr]">
        <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-semibold">
                Revenue timeline ({PERIOD_LABELS[period]})
              </h2>
              <p className="text-[13.5px] text-muted-foreground">
                Daily completed sales totals inside the selected period
              </p>
            </div>
            <TrendingUp className="h-5 w-5 text-primary" />
          </div>

          {dailyBuckets.length === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed p-10 text-center">
              <BarChart3 className="mx-auto h-8 w-8 text-muted-foreground/60" />
              <p className="mt-2 text-[15px] font-semibold">
                No completed sales recorded in this date range
              </p>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                Reports strictly use real database transactions without
                fabricated numbers.
              </p>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {dailyBuckets.map((day) => {
                const maxDay = Math.max(
                  1,
                  ...dailyBuckets.map((b) => b.revenue),
                )
                const pct = Math.max(4, (day.revenue / maxDay) * 100)
                return (
                  <div key={day.date} className="space-y-1">
                    <div className="flex items-center justify-between text-[13.5px]">
                      <span className="font-medium">
                        {formatDate(day.date)} ({day.count} sale
                        {day.count === 1 ? '' : 's'})
                      </span>
                      <span className="tabular font-bold">
                        {formatPeso(day.revenue)}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
          <h2 className="text-[17px] font-semibold">
            Revenue by payment method
          </h2>
          <p className="text-[13.5px] text-muted-foreground">
            Breakdown of completed payments in {settings.name}
          </p>
          <ul className="mt-5 space-y-4">
            {revenueByMethod.map((row) => {
              const share =
                totalRevenue > 0 ? (row.total / totalRevenue) * 100 : 0
              return (
                <li key={row.method}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13.5px] sm:text-[14px]">
                    <span className="font-semibold">
                      {row.label}{' '}
                      <span className="text-[12px] font-normal text-muted-foreground sm:text-[12.5px]">
                        ({row.count} receipt{row.count === 1 ? '' : 's'})
                      </span>
                    </span>
                    <span className="tabular font-bold">
                      {formatPeso(row.total)}{' '}
                      <span className="text-[12px] font-normal text-muted-foreground">
                        ({share.toFixed(1)}%)
                      </span>
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-4 py-4 sm:px-6 sm:py-5">
          <h2 className="text-[17px] font-semibold">
            Best-selling products &amp; revenue contribution
          </h2>
          <p className="text-[13.5px] text-muted-foreground">
            Ranked by revenue share across completed transactions
          </p>
        </div>
        {productContribution.length === 0 ? (
          <p className="px-6 py-10 text-center text-[14.5px] text-muted-foreground">
            No product sales recorded in this period.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Rank</TableHead>
                <TableHead>Product &amp; Variant</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">Units Sold</TableHead>
                <TableHead className="text-right">Gross Revenue</TableHead>
                <TableHead className="pr-6 text-right">Revenue Share</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {productContribution.map((item, idx) => {
                const share =
                  totalRevenue > 0 ? (item.revenue / totalRevenue) * 100 : 0
                return (
                  <TableRow key={item.variantId}>
                    <TableCell className="pl-6 font-bold text-muted-foreground">
                      #{idx + 1}
                    </TableCell>
                    <TableCell>
                      <p className="font-semibold">{item.productName}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {item.variantName}
                      </p>
                    </TableCell>
                    <TableCell className="font-mono text-[13px]">
                      {item.sku}
                    </TableCell>
                    <TableCell className="tabular text-right font-semibold">
                      {item.qtySold}
                    </TableCell>
                    <TableCell className="tabular text-right font-bold">
                      {formatPeso(item.revenue)}
                    </TableCell>
                    <TableCell className="tabular pr-6 text-right font-semibold text-primary-deep">
                      {share.toFixed(1)}%
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="border-b px-4 py-4 sm:px-6 sm:py-5">
          <h2 className="text-[17px] font-semibold">
            Inventory movement summary
          </h2>
          <p className="text-[13.5px] text-muted-foreground">
            Aggregated stock additions and deductions by movement type in the
            selected date range
          </p>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Movement Type</TableHead>
              <TableHead className="text-right">Recorded Events</TableHead>
              <TableHead className="pr-6 text-right">
                Net Quantity Change
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {movementBreakdown.map((row) => (
              <TableRow key={row.type}>
                <TableCell className="pl-6 font-semibold">
                  {row.label}
                </TableCell>
                <TableCell className="tabular text-right">
                  {row.events}
                </TableCell>
                <TableCell className="tabular pr-6 text-right font-bold">
                  {row.netQty > 0 ? `+${row.netQty}` : row.netQty} units
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}
