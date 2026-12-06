import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Building2,
  Clock,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Truck,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  PageHeader,
  ProductSwatch,
  StatTile,
  StatusBadge,
  StockPill,
} from '@/components/sweetsync/parts'
import {
  PAYMENT_METHOD_LABELS,
  type DbCategory,
  type DbPaymentMethod,
  type DbSale,
} from '@/lib/fixtures'
import {
  formatDate,
  formatPeso,
  formatPesoShort,
  formatTime,
  greeting,
  isSameDay,
} from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/dashboard')({
  head: () => ({ meta: [{ title: 'Dashboard · SweetSync' }] }),
  component: DashboardPage,
})

type Period = 'today' | 'week' | 'month' | 'all'
type BreakdownMode = 'category' | 'payment'

const PERIOD_LABEL: Record<Period, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
  all: 'All time',
}

const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
]

function periodStart(period: Period, now: Date): Date | null {
  if (period === 'all') return null
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (period === 'week') start.setDate(start.getDate() - 6)
  if (period === 'month') start.setDate(1)
  return start
}

/** Computes a sale's revenue & unit count restricted to a category (or full sale when categoryId === 'all'). */
function saleMetricsForCategory(
  sale: DbSale,
  categoryId: string,
  variantCategoryMap: Map<number, number>,
): { revenue: number; units: number; matched: boolean } {
  if (categoryId === 'all') {
    return {
      revenue: sale.total_due,
      units: sale.items.reduce((sum, item) => sum + item.qty, 0),
      matched: true,
    }
  }
  const targetCat = Number(categoryId)
  let catGross = 0
  let catUnits = 0
  for (const item of sale.items) {
    const cat = variantCategoryMap.get(item.variant_id)
    if (cat === targetCat) {
      catGross += item.qty * item.unit_price
      catUnits += item.qty
    }
  }
  if (catUnits === 0) return { revenue: 0, units: 0, matched: false }
  const discountRatio =
    sale.subtotal > 0 ? Math.max(0, 1 - sale.discount / sale.subtotal) : 1
  return {
    revenue: Math.round(catGross * discountRatio * 100) / 100,
    units: catUnits,
    matched: true,
  }
}

function DashboardPage() {
  const {
    user,
    branchEnabled,
    branches,
    activeBranchId,
    categories,
    sales,
    variants,
    vendors,
    productPhotos,
    getVariantThreshold,
    refreshData,
  } = useSweetSync()
  const [period, setPeriod] = useState<Period>('month')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [breakdownMode, setBreakdownMode] = useState<BreakdownMode>('category')
  const [refreshing, setRefreshing] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const showBranchComparison =
    branchEnabled &&
    user?.role === 'owner' &&
    activeBranchId === 'all' &&
    branches.length > 0

  // Keep dashboard KPIs and charts synced with live MySQL whenever the user returns here.
  useEffect(() => {
    void refreshData().catch(() => undefined)
  }, [refreshData])

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await refreshData()
      setNow(new Date())
      toast.success('Dashboard synced with latest MySQL records.')
    } catch {
      toast.error('Could not refresh live data. Please try again.')
    } finally {
      setRefreshing(false)
    }
  }, [refreshData])

  const variantCategoryMap = useMemo(() => {
    const map = new Map<number, number>()
    for (const v of variants) map.set(v.variant_id, v.category_id)
    return map
  }, [variants])

  const inPeriod = useMemo(() => {
    const start = periodStart(period, now)
    if (!start) return sales
    const startMs = start.getTime()
    return sales.filter((sale) => new Date(sale.sale_date).getTime() >= startMs)
  }, [sales, period, now])

  const completed = useMemo(() => {
    return inPeriod.filter((sale) => {
      if (sale.sale_status !== 'completed') return false
      if (categoryFilter === 'all') return true
      return saleMetricsForCategory(sale, categoryFilter, variantCategoryMap)
        .matched
    })
  }, [inPeriod, categoryFilter, variantCategoryMap])

  const nonVoidedCount = useMemo(() => {
    return inPeriod.filter((sale) => {
      if (sale.sale_status === 'voided') return false
      if (categoryFilter === 'all') return true
      return saleMetricsForCategory(sale, categoryFilter, variantCategoryMap)
        .matched
    }).length
  }, [inPeriod, categoryFilter, variantCategoryMap])

  const revenue = useMemo(
    () =>
      completed.reduce(
        (sum, sale) =>
          sum +
          saleMetricsForCategory(sale, categoryFilter, variantCategoryMap)
            .revenue,
        0,
      ),
    [completed, categoryFilter, variantCategoryMap],
  )

  const itemsSold = useMemo(
    () =>
      completed.reduce(
        (sum, sale) =>
          sum +
          saleMetricsForCategory(sale, categoryFilter, variantCategoryMap)
            .units,
        0,
      ),
    [completed, categoryFilter, variantCategoryMap],
  )

  const branchComparison = useMemo(() => {
    if (!showBranchComparison) return []
    return branches.map((b) => {
      const branchSales = completed.filter((s) => s.branch_id === b.branch_id)
      const branchRev = branchSales.reduce(
        (sum, sale) =>
          sum +
          saleMetricsForCategory(sale, categoryFilter, variantCategoryMap)
            .revenue,
        0,
      )
      const stockUnits = variants.reduce(
        (sum, v) => sum + (v.branch_stocks?.[b.branch_id] ?? 0),
        0,
      )
      const lowCount = variants.filter(
        (v) =>
          v.is_active &&
          (v.branch_stocks?.[b.branch_id] ?? 0) <=
            getVariantThreshold(v.variant_id),
      ).length
      return {
        branch: b,
        orders: branchSales.length,
        revenue: branchRev,
        avgTicket: branchSales.length > 0 ? branchRev / branchSales.length : 0,
        stockUnits,
        lowCount,
      }
    })
  }, [
    showBranchComparison,
    branches,
    completed,
    categoryFilter,
    variantCategoryMap,
    variants,
    getVariantThreshold,
  ])

  const pending = useMemo(
    () => sales.filter((sale) => sale.sale_status === 'draft'),
    [sales],
  )
  const pendingTotal = useMemo(
    () => pending.reduce((sum, sale) => sum + sale.total_due, 0),
    [pending],
  )

  const filteredVariants = useMemo(() => {
    if (categoryFilter === 'all') return variants
    const catId = Number(categoryFilter)
    return variants.filter((v) => v.category_id === catId)
  }, [variants, categoryFilter])

  const lowStock = useMemo(
    () =>
      filteredVariants
        .filter(
          (v) => v.is_active && v.stock_qty <= getVariantThreshold(v.variant_id),
        )
        .sort((a, b) => a.stock_qty - b.stock_qty),
    [filteredVariants, getVariantThreshold],
  )

  const totalStockUnits = useMemo(
    () => filteredVariants.reduce((sum, v) => sum + v.stock_qty, 0),
    [filteredVariants],
  )

  const bestSellers = useMemo(() => {
    const totals = new Map<
      number,
      {
        variantId: number
        productId: number
        categoryId: number
        name: string
        variantName: string
        photoUrl: string | null
        qty: number
        revenue: number
      }
    >()
    const targetCat = categoryFilter === 'all' ? null : Number(categoryFilter)
    for (const sale of completed) {
      for (const item of sale.items) {
        const v = variants.find((va) => va.variant_id === item.variant_id)
        const catId = v?.category_id ?? 1
        if (targetCat !== null && catId !== targetCat) continue
        const entry = totals.get(item.variant_id) ?? {
          variantId: item.variant_id,
          productId: item.product_id,
          categoryId: catId,
          name: item.product_name,
          variantName: item.variant_name,
          photoUrl: v?.photo_url ?? null,
          qty: 0,
          revenue: 0,
        }
        entry.qty += item.qty
        entry.revenue += item.qty * item.unit_price
        totals.set(item.variant_id, entry)
      }
    }
    return [...totals.values()]
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6)
  }, [completed, variants, categoryFilter])

  const breakdownSlices = useMemo(() => {
    if (breakdownMode === 'category') {
      const byCat = new Map<
        number,
        { key: string; label: string; value: number; meta: string }
      >()
      for (const c of categories) {
        byCat.set(c.category_id, {
          key: String(c.category_id),
          label: c.category_name,
          value: 0,
          meta: '0 units',
        })
      }
      const unitsByCat = new Map<number, number>()
      const periodCompleted = inPeriod.filter(
        (sale) => sale.sale_status === 'completed',
      )
      for (const sale of periodCompleted) {
        const discountRatio =
          sale.subtotal > 0 ? Math.max(0, 1 - sale.discount / sale.subtotal) : 1
        for (const item of sale.items) {
          const catId = variantCategoryMap.get(item.variant_id) ?? 1
          const bucket = byCat.get(catId)
          if (bucket) {
            bucket.value += item.qty * item.unit_price * discountRatio
            unitsByCat.set(catId, (unitsByCat.get(catId) ?? 0) + item.qty)
          }
        }
      }
      return [...byCat.entries()]
        .map(([catId, bucket]) => ({
          ...bucket,
          value: Math.round(bucket.value * 100) / 100,
          meta: `${unitsByCat.get(catId) ?? 0} units sold`,
        }))
        .filter((s) => s.value > 0)
        .sort((a, b) => b.value - a.value)
    }

    const byPay = new Map<
      DbPaymentMethod,
      { value: number; count: number }
    >()
    for (const sale of completed) {
      const m = sale.payment_method
      const cur = byPay.get(m) ?? { value: 0, count: 0 }
      cur.value += saleMetricsForCategory(
        sale,
        categoryFilter,
        variantCategoryMap,
      ).revenue
      cur.count += 1
      byPay.set(m, cur)
    }
    return [...byPay.entries()]
      .map(([method, data]) => ({
        key: method,
        label: PAYMENT_METHOD_LABELS[method] ?? method,
        value: Math.round(data.value * 100) / 100,
        meta: `${data.count} sale${data.count === 1 ? '' : 's'}`,
      }))
      .filter((s) => s.value > 0)
      .sort((a, b) => b.value - a.value)
  }, [
    breakdownMode,
    categories,
    inPeriod,
    completed,
    categoryFilter,
    variantCategoryMap,
  ])

  const selectedCategoryName =
    categoryFilter === 'all'
      ? 'All categories'
      : (categories.find((c) => String(c.category_id) === categoryFilter)
          ?.category_name ?? 'Filtered category')

  const firstName = user?.name.split(' ')[0] ?? ''

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow={now.toLocaleDateString('en-PH', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        })}
        title={`${greeting(now)}, ${firstName}`}
        actions={
          <>
            <Tabs
              value={period}
              onValueChange={(value) => setPeriod(value as Period)}
              className="w-full sm:w-auto"
            >
              <TabsList className="grid h-auto w-full grid-cols-2 gap-1 bg-secondary p-1 sm:inline-flex sm:h-10.5 sm:w-auto sm:gap-0">
                {(Object.keys(PERIOD_LABEL) as Period[]).map((key) => (
                  <TabsTrigger
                    key={key}
                    value={key}
                    className="px-2.5 py-1.5 text-[12.5px] sm:px-3 sm:py-1 sm:text-[13px]"
                  >
                    {PERIOD_LABEL[key]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger
                  className="h-10 min-w-0 flex-1 bg-card sm:h-10.5 sm:w-[175px] sm:flex-none"
                  aria-label="Filter dashboard by category"
                >
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  {categories.map((cat: DbCategory) => (
                    <SelectItem
                      key={cat.category_id}
                      value={String(cat.category_id)}
                    >
                      {cat.category_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0"
                aria-label="Refresh dashboard data"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
              >
                <RefreshCw
                  className={cn('h-4 w-4', refreshing && 'animate-spin')}
                />
              </Button>
            </div>

            <Button asChild className="hidden sm:inline-flex">
              <Link to="/sale/new">
                <Plus /> Record New Sale
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Total revenue"
          value={formatPesoShort(revenue)}
          hint={`${PERIOD_LABEL[period]} · ${selectedCategoryName} · ${completed.length} completed`}
          icon={Wallet}
        />
        <StatTile
          label="Transactions"
          value={String(nonVoidedCount)}
          hint={
            completed.length
              ? `Average sale ${formatPesoShort(revenue / completed.length)}`
              : 'No completed sales match these filters'
          }
          icon={Receipt}
        />
        <StatTile
          label="Units sold"
          value={String(itemsSold)}
          hint={`${totalStockUnits} units on hand (${selectedCategoryName})`}
          icon={Package}
          tone="gold"
        />
        <StatTile
          label="Draft / Pending sales"
          value={formatPesoShort(pendingTotal)}
          hint={`${pending.length} draft receipt${pending.length === 1 ? '' : 's'} · ${vendors.length} supplier vendor${vendors.length === 1 ? '' : 's'}`}
          icon={Clock}
          tone="warning"
        />
      </div>

      {/* Primary Charts Row: 2 Live MySQL Visualizations */}
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1.45fr_1fr]">
        <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold sm:text-[17px]">
                Revenue trend
              </h2>
              <p className="text-[13px] text-muted-foreground sm:text-[13.5px]">
                {period === 'today'
                  ? 'Completed sales today by 2-hour block'
                  : period === 'week'
                    ? 'Completed sales over the last 7 days'
                    : period === 'month'
                      ? 'Completed sales this month'
                      : 'Completed sales across the latest 14 days'}{' '}
                · {selectedCategoryName}
              </p>
            </div>
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline sm:text-[13.5px]"
            >
              View sales history <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <RevenueChart
            sales={sales}
            period={period}
            categoryId={categoryFilter}
            variantCategoryMap={variantCategoryMap}
            now={now}
          />
        </section>

        <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold sm:text-[17px]">
                {breakdownMode === 'category'
                  ? 'Revenue by category'
                  : 'Revenue by payment method'}
              </h2>
              <p className="text-[13px] text-muted-foreground sm:text-[13.5px]">
                {PERIOD_LABEL[period]} · live MySQL breakdown
              </p>
            </div>
            <div
              className="inline-flex shrink-0 rounded-lg bg-secondary p-0.5 text-[12.5px]"
              role="group"
              aria-label="Breakdown chart mode"
            >
              <button
                type="button"
                onClick={() => setBreakdownMode('category')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  breakdownMode === 'category'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Category
              </button>
              <button
                type="button"
                onClick={() => setBreakdownMode('payment')}
                className={cn(
                  'rounded-md px-2.5 py-1 font-medium transition-colors',
                  breakdownMode === 'payment'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Payment
              </button>
            </div>
          </div>
          <BreakdownDonutChart
            slices={breakdownSlices}
            emptyLabel={`No completed sales in ${PERIOD_LABEL[period].toLowerCase()} yet.`}
          />
        </section>
      </div>

      {/* Secondary Insights Row: Recent Transactions, Best Sellers & Low Stock */}
      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[1.45fr_1fr]">
        <section className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between gap-2 px-4 pt-4 sm:px-6 sm:pt-6">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold sm:text-[17px]">
                Recent transactions
              </h2>
              <p className="text-[13px] text-muted-foreground sm:text-[13.5px]">
                Latest walk-in receipts recorded at the counter
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/sales">View all</Link>
              </Button>
            </div>
          </div>
          {sales.length === 0 ? (
            <div className="m-4 rounded-xl border border-dashed p-6 text-center sm:m-6 sm:p-8">
              <p className="text-[15px] font-medium">
                No sales transactions recorded yet.
              </p>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                Ring up a walk-in order in Record New Sale to generate your
                first receipt.
              </p>
              <Button asChild size="sm" className="mt-4">
                <Link to="/sale/new">
                  <Plus /> Record New Sale
                </Link>
              </Button>
            </div>
          ) : (
            <ul className="mt-3 divide-y sm:mt-4">
              {sales.slice(0, 7).map((sale) => (
                <li
                  key={sale.sale_id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-4 py-3 text-[14px] sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-4 sm:text-[14.5px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <p className="truncate font-semibold">
                        {sale.receipt_no} · Walk-in customer
                      </p>
                      {showBranchComparison && sale.branch_code ? (
                        <span className="shrink-0 rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">
                          {sale.branch_code}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[12.5px] text-muted-foreground sm:text-[13px]">
                      {isSameDay(new Date(sale.sale_date), now)
                        ? `Today, ${formatTime(sale.sale_date)}`
                        : formatDate(sale.sale_date)}{' '}
                      ·{' '}
                      {PAYMENT_METHOD_LABELS[sale.payment_method] ??
                        sale.payment_method}{' '}
                      · Cashier: {sale.employee_name}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                    <StatusBadge status={sale.sale_status} />
                    <p className="tabular text-right text-[14px] font-bold sm:w-24 sm:text-[15px]">
                      {formatPeso(sale.total_due)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="min-w-0 space-y-4 sm:space-y-5">
          <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold sm:text-[17px]">
                  Best sellers
                </h2>
                <p className="truncate text-[13px] text-muted-foreground sm:text-[13.5px]">
                  Top SKUs · {PERIOD_LABEL[period].toLowerCase()} ·{' '}
                  {selectedCategoryName}
                </p>
              </div>
              <Link
                to="/reports"
                className="shrink-0 text-[13px] font-semibold text-primary hover:underline"
              >
                Full reports
              </Link>
            </div>
            {bestSellers.length === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed p-5 text-center">
                <p className="text-[14px] font-medium">
                  No completed sales match these filters yet.
                </p>
              </div>
            ) : (
              <ol className="mt-4 space-y-3">
                {bestSellers.slice(0, 5).map((item, index) => {
                  const share = item.qty / bestSellers[0].qty
                  return (
                    <li
                      key={item.variantId}
                      className="flex items-center gap-3"
                    >
                      <span className="w-4 text-[13px] font-bold text-muted-foreground">
                        {index + 1}
                      </span>
                      <ProductSwatch
                        name={item.variantName}
                        categoryId={item.categoryId}
                        productId={item.variantId}
                        photoUrl={
                          item.photoUrl ?? productPhotos[item.productId] ?? null
                        }
                        className="h-10 w-10"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-[13.5px] font-semibold">
                            {item.name}{' '}
                            <span className="font-normal text-muted-foreground">
                              · {item.variantName}
                            </span>
                          </p>
                          <p className="tabular shrink-0 text-[12.5px] font-semibold">
                            {item.qty} · {formatPesoShort(item.revenue)}
                          </p>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max(8, share * 100)}%` }}
                          />
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section className="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <AlertTriangle className="h-5 w-5 shrink-0 text-warning" />
                <h2 className="truncate text-[16px] font-semibold sm:text-[17px]">
                  Low &amp; out-of-stock
                </h2>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link to="/inventory">
                  <Boxes className="h-4 w-4" /> Restock
                </Link>
              </Button>
            </div>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {lowStock.length} active variant
              {lowStock.length === 1 ? '' : 's'} at or below threshold
            </p>
            {lowStock.length === 0 ? (
              <p className="mt-6 text-center text-[14px] text-muted-foreground">
                All active product variants are above threshold.
              </p>
            ) : (
              <ul className="mt-3 max-h-[240px] space-y-2 overflow-y-auto pr-1">
                {lowStock.slice(0, 8).map((variant) => {
                  const threshold = getVariantThreshold(variant.variant_id)
                  return (
                    <li
                      key={variant.variant_id}
                      className="flex items-center gap-3 rounded-xl border border-dashed px-3 py-2.5"
                    >
                      <ProductSwatch
                        name={variant.variant_name}
                        categoryId={variant.category_id}
                        productId={variant.variant_id}
                        photoUrl={
                          variant.photo_url ??
                          productPhotos[variant.product_id] ??
                          null
                        }
                        className="h-9 w-9"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-semibold">
                          {variant.product_name}
                        </p>
                        <p className="truncate text-[12px] text-muted-foreground">
                          {variant.variant_name} ({variant.sku})
                        </p>
                      </div>
                      <StockPill
                        stockQty={variant.stock_qty}
                        threshold={threshold}
                        movementCount={variant.movement_count}
                      />
                    </li>
                  )
                })}
              </ul>
            )}

            <div className="mt-4 flex items-center justify-between rounded-xl bg-muted/60 px-4 py-2.5 text-[13px]">
              <span className="flex items-center gap-2 font-medium text-muted-foreground">
                <Truck className="h-4 w-4 text-primary" />
                Suppliers ({vendors.length})
              </span>
              <Link
                to="/customers"
                className="font-semibold text-primary hover:underline"
              >
                Manage Vendors →
              </Link>
            </div>
          </section>
        </div>
      </div>

      {showBranchComparison ? (
        <section className="rounded-xl border bg-card p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-primary" />
              <div>
                <h2 className="text-[16px] font-semibold sm:text-[17px]">
                  Branch Comparison
                </h2>
                <p className="text-[13px] text-muted-foreground">
                  Live completed sales ({PERIOD_LABEL[period].toLowerCase()}) and
                  current inventory per store · test data excluded
                </p>
              </div>
            </div>
            <Link
              to="/reports"
              className="text-[13px] font-semibold text-primary hover:underline"
            >
              Full branch report →
            </Link>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 sm:gap-4">
            {branchComparison.map((item) => (
              <div
                key={item.branch.branch_id}
                className="rounded-xl border bg-muted/30 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold">
                      {item.branch.branch_name}
                    </p>
                    <p className="truncate text-[12px] text-muted-foreground">
                      {item.branch.address ?? item.branch.branch_code}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border bg-card px-2.5 py-0.5 font-mono text-[11px] font-bold">
                    {item.branch.branch_code}
                  </span>
                </div>
                <div className="mt-3.5 grid grid-cols-3 gap-2 border-t pt-3 text-[12.5px]">
                  <div>
                    <p className="text-muted-foreground">Revenue</p>
                    <p className="tabular font-bold text-primary-deep">
                      {formatPesoShort(item.revenue)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {item.orders} sale{item.orders === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Avg ticket</p>
                    <p className="tabular font-semibold">
                      {formatPeso(item.avgTicket)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Live stock</p>
                    <p className="tabular font-semibold">
                      {item.stockUnits} units
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {item.lowCount} low-stock
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function RevenueChart({
  sales,
  period,
  categoryId,
  variantCategoryMap,
  now,
}: {
  sales: DbSale[]
  period: Period
  categoryId: string
  variantCategoryMap: Map<number, number>
  now: Date
}) {
  const [hover, setHover] = useState<number | null>(null)

  const buckets = useMemo(() => {
    if (period === 'today') {
      const list: { label: string; detail: string; revenue: number; count: number }[] = []
      for (let h = 6; h <= 22; h += 2) {
        const displayH = h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`
        list.push({
          label: displayH,
          detail: `${displayH} – ${h + 2 > 12 ? `${h + 2 - 12}p` : `${h + 2}a`}`,
          revenue: 0,
          count: 0,
        })
      }
      for (const sale of sales) {
        if (sale.sale_status !== 'completed') continue
        const dt = new Date(sale.sale_date)
        if (!isSameDay(dt, now)) continue
        const metrics = saleMetricsForCategory(sale, categoryId, variantCategoryMap)
        if (!metrics.matched) continue
        const idx = Math.min(
          list.length - 1,
          Math.max(0, Math.floor((dt.getHours() - 6) / 2)),
        )
        list[idx].revenue += metrics.revenue
        list[idx].count += 1
      }
      return list
    }

    const dayCount = period === 'week' ? 7 : period === 'month' ? 14 : 14
    const list: {
      date: Date
      label: string
      detail: string
      revenue: number
      count: number
    }[] = []
    for (let offset = dayCount - 1; offset >= 0; offset--) {
      const date = new Date(now)
      date.setHours(0, 0, 0, 0)
      date.setDate(date.getDate() - offset)
      list.push({
        date,
        label: date.toLocaleDateString('en-PH', {
          month: 'short',
          day: 'numeric',
        }),
        detail: formatDate(date.toISOString()),
        revenue: 0,
        count: 0,
      })
    }
    for (const sale of sales) {
      if (sale.sale_status !== 'completed') continue
      const metrics = saleMetricsForCategory(sale, categoryId, variantCategoryMap)
      if (!metrics.matched) continue
      const day = list.find((entry) =>
        isSameDay(entry.date, new Date(sale.sale_date)),
      )
      if (day) {
        day.revenue += metrics.revenue
        day.count += 1
      }
    }
    return list
  }, [sales, period, categoryId, variantCategoryMap, now])

  const width = 660
  const height = 240
  const pad = { top: 20, right: 16, bottom: 32, left: 54 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const max = Math.max(500, ...buckets.map((d) => d.revenue))
  const step = max <= 2000 ? 500 : 1000
  const niceMax = Math.ceil(max / step) * step
  const denom = Math.max(1, buckets.length - 1)
  const x = (i: number) => pad.left + (i / denom) * innerW
  const y = (v: number) => pad.top + innerH - (v / niceMax) * innerH
  const line = buckets
    .map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.revenue)}`)
    .join(' ')
  const area = `${line} L${x(buckets.length - 1)},${pad.top + innerH} L${x(0)},${pad.top + innerH} Z`
  const ticks = [0, 0.5, 1].map((t) => t * niceMax)
  const activeIndex = hover !== null && hover < buckets.length ? hover : null
  const active = activeIndex !== null ? buckets[activeIndex] : null

  return (
    <div className="relative mt-5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Revenue trend chart for ${PERIOD_LABEL[period]}`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="revenue-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--border)"
              strokeDasharray={tick === 0 ? undefined : '3 4'}
            />
            <text
              x={pad.left - 8}
              y={y(tick) + 4}
              textAnchor="end"
              className="fill-muted-foreground text-[11px]"
            >
              {tick >= 1000 ? `₱${(tick / 1000).toFixed(tick % 1000 ? 1 : 0)}k` : `₱${tick}`}
            </text>
          </g>
        ))}
        <path d={area} fill="url(#revenue-fill)" />
        <path
          d={line}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {buckets.map((d, i) => {
          const showLabel =
            buckets.length <= 9 || i % 2 === (buckets.length - 1) % 2
          return (
            <g key={`${d.label}-${i}`}>
              {showLabel ? (
                <text
                  x={x(i)}
                  y={height - 8}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[11px]"
                >
                  {d.label}
                </text>
              ) : null}
              <circle
                cx={x(i)}
                cy={y(d.revenue)}
                r={d.revenue > 0 ? 3.2 : 0}
                fill="var(--primary)"
              />
              <rect
                x={x(i) - innerW / denom / 2}
                y={pad.top}
                width={innerW / denom}
                height={innerH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${d.detail}: ${formatPeso(d.revenue)} from ${d.count} sales`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          )
        })}
        {active && activeIndex !== null ? (
          <g pointerEvents="none">
            <line
              x1={x(activeIndex)}
              x2={x(activeIndex)}
              y1={pad.top}
              y2={pad.top + innerH}
              stroke="var(--gold)"
            />
            <circle
              cx={x(activeIndex)}
              cy={y(active.revenue)}
              r={5.5}
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth={2.4}
            />
          </g>
        ) : null}
      </svg>
      {active && activeIndex !== null ? (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border bg-popover px-3 py-2 text-[12.5px] shadow-md"
          style={{
            left: `${Math.min(86, Math.max(14, (x(activeIndex) / width) * 100))}%`,
          }}
        >
          <p className="font-semibold">{formatPeso(active.revenue)}</p>
          <p className="text-muted-foreground">
            {active.detail} · {active.count} sale{active.count === 1 ? '' : 's'}
          </p>
        </div>
      ) : null}
    </div>
  )
}

function BreakdownDonutChart({
  slices,
  emptyLabel,
}: {
  slices: Array<{ key: string; label: string; value: number; meta: string }>
  emptyLabel: string
}) {
  const total = slices.reduce((sum, s) => sum + s.value, 0)

  if (slices.length === 0 || total <= 0) {
    return (
      <div className="mt-6 flex min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center">
        <p className="text-[14.5px] font-medium">{emptyLabel}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Switch the time period or record a completed sale to visualize live
          revenue shares.
        </p>
      </div>
    )
  }

  const size = 164
  const radius = 58
  const strokeWidth = 22
  const circumference = 2 * Math.PI * radius
  const arcs: Array<{
    key: string
    dashLength: number
    dashOffset: number
    color: string
  }> = []
  let offset = 0
  for (let index = 0; index < slices.length; index++) {
    const slice = slices[index]
    const fraction = slice.value / total
    const dashLength = Math.max(0, fraction * circumference)
    arcs.push({
      key: slice.key,
      dashLength,
      dashOffset: -offset * circumference,
      color: CHART_COLORS[index % CHART_COLORS.length],
    })
    offset += fraction
  }

  return (
    <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative shrink-0">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={`Revenue breakdown chart totaling ${formatPeso(total)}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={strokeWidth}
          />
          {arcs.map((arc) => (
            <circle
              key={arc.key}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={arc.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${arc.dashLength} ${circumference}`}
              strokeDashoffset={arc.dashOffset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Total
          </span>
          <span className="tabular text-[15px] font-bold">
            {formatPesoShort(total)}
          </span>
        </div>
      </div>

      <ul className="w-full min-w-0 flex-1 space-y-2.5">
        {slices.map((slice, index) => {
          const pct = Math.round((slice.value / total) * 100)
          return (
            <li key={slice.key} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[13.5px]">
                <span className="flex min-w-0 items-center gap-2 font-medium">
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        CHART_COLORS[index % CHART_COLORS.length],
                    }}
                  />
                  <span className="truncate">{slice.label}</span>
                </span>
                <span className="tabular shrink-0 font-semibold">
                  {formatPesoShort(slice.value)}{' '}
                  <span className="font-normal text-muted-foreground">
                    ({pct}%)
                  </span>
                </span>
              </div>
              <p className="pl-4.5 text-[12px] text-muted-foreground">
                {slice.meta}
              </p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
