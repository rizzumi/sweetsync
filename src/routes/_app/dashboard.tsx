import { useMemo, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Clock,
  Package,
  Plus,
  Receipt,
  Truck,
  Wallet,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  PageHeader,
  ProductSwatch,
  StatTile,
  StatusBadge,
  StockPill,
} from '@/components/sweetsync/parts'
import { PAYMENT_METHOD_LABELS, type DbSale } from '@/lib/fixtures'
import {
  formatPeso,
  formatPesoShort,
  formatTime,
  formatDate,
  greeting,
  isSameDay,
} from '@/lib/format'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/_app/dashboard')({
  head: () => ({ meta: [{ title: 'Dashboard · SweetSync' }] }),
  component: DashboardPage,
})

type Period = 'today' | 'week' | 'month'

const PERIOD_LABEL: Record<Period, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
}

function periodStart(period: Period, now: Date) {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (period === 'week') start.setDate(start.getDate() - start.getDay())
  if (period === 'month') start.setDate(1)
  return start
}

function DashboardPage() {
  const {
    user,
    sales,
    variants,
    vendors,
    productPhotos,
    getVariantThreshold,
  } = useSweetSync()
  const [period, setPeriod] = useState<Period>('today')
  const now = useMemo(() => new Date(), [])

  const inPeriod = useMemo(() => {
    const start = periodStart(period, now).getTime()
    return sales.filter((sale) => new Date(sale.sale_date).getTime() >= start)
  }, [sales, period, now])

  const completed = useMemo(
    () => inPeriod.filter((sale) => sale.sale_status === 'completed'),
    [inPeriod],
  )
  const revenue = completed.reduce((sum, sale) => sum + sale.total_due, 0)
  const itemsSold = completed.reduce(
    (sum, sale) => sum + sale.items.reduce((n, item) => n + item.qty, 0),
    0,
  )
  const pending = sales.filter((sale) => sale.sale_status === 'draft')
  const pendingTotal = pending.reduce((sum, sale) => sum + sale.total_due, 0)

  const lowStock = useMemo(
    () =>
      variants
        .filter(
          (v) => v.is_active && v.stock_qty <= getVariantThreshold(v.variant_id),
        )
        .sort((a, b) => a.stock_qty - b.stock_qty),
    [variants, getVariantThreshold],
  )

  const totalStockUnits = useMemo(
    () => variants.reduce((sum, v) => sum + v.stock_qty, 0),
    [variants],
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
    for (const sale of completed) {
      for (const item of sale.items) {
        const v = variants.find((va) => va.variant_id === item.variant_id)
        const entry = totals.get(item.variant_id) ?? {
          variantId: item.variant_id,
          productId: item.product_id,
          categoryId: v?.category_id ?? 1,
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
  }, [completed, variants])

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
        description="Live overview of counter sales, variant stock levels, and supplier records."
        actions={
          <>
            <Tabs
              value={period}
              onValueChange={(value) => setPeriod(value as Period)}
            >
              <TabsList className="h-10.5 bg-secondary p-1">
                {(Object.keys(PERIOD_LABEL) as Period[]).map((key) => (
                  <TabsTrigger
                    key={key}
                    value={key}
                    className="px-3.5 text-[13.5px]"
                  >
                    {PERIOD_LABEL[key]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <Button asChild className="hidden sm:inline-flex">
              <Link to="/sale/new">
                <Plus /> Record New Sale
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Total revenue"
          value={formatPesoShort(revenue)}
          hint={`${PERIOD_LABEL[period]} · ${completed.length} completed sale${completed.length === 1 ? '' : 's'}`}
          icon={Wallet}
        />
        <StatTile
          label="Transactions"
          value={String(
            inPeriod.filter((s) => s.sale_status !== 'voided').length,
          )}
          hint={
            completed.length
              ? `Average sale ${formatPesoShort(revenue / completed.length)}`
              : 'No completed sales in this period yet'
          }
          icon={Receipt}
        />
        <StatTile
          label="Units sold"
          value={String(itemsSold)}
          hint={`${totalStockUnits} total units currently on hand`}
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

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="rounded-xl border bg-card p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold">Revenue trend</h2>
              <p className="text-[13.5px] text-muted-foreground">
                Completed sales over the last 14 days
              </p>
            </div>
            <Link
              to="/sales"
              className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-primary hover:underline"
            >
              View sales history <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <RevenueChart sales={sales} now={now} />
        </section>

        <section className="rounded-xl border bg-card p-6">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[17px] font-semibold">Best sellers</h2>
              <p className="text-[13.5px] text-muted-foreground">
                Ranked by units sold · {PERIOD_LABEL[period].toLowerCase()}
              </p>
            </div>
            <Link
              to="/reports"
              className="text-[13px] font-semibold text-primary hover:underline"
            >
              Full reports
            </Link>
          </div>
          {bestSellers.length === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed p-6 text-center">
              <p className="text-[14.5px] font-medium">
                No completed sales in this period yet.
              </p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                Record a sale at the counter to see live product rankings.
              </p>
            </div>
          ) : (
            <ol className="mt-5 space-y-3.5">
              {bestSellers.map((item, index) => {
                const share = item.qty / bestSellers[0].qty
                return (
                  <li key={item.variantId} className="flex items-center gap-3.5">
                    <span className="w-5 text-[13.5px] font-bold text-muted-foreground">
                      {index + 1}
                    </span>
                    <ProductSwatch
                      name={item.variantName}
                      categoryId={item.categoryId}
                      productId={item.variantId}
                      photoUrl={
                        item.photoUrl ?? productPhotos[item.productId] ?? null
                      }
                      className="h-11 w-11"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[14.5px] font-semibold">
                          {item.name}{' '}
                          <span className="font-normal text-muted-foreground">
                            · {item.variantName}
                          </span>
                        </p>
                        <p className="tabular shrink-0 text-[13.5px] font-semibold">
                          {item.qty} sold · {formatPesoShort(item.revenue)}
                        </p>
                      </div>
                      <div className="mt-2 h-2 rounded-full bg-muted">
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
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="rounded-xl border bg-card">
          <div className="flex items-center justify-between px-6 pt-6">
            <div>
              <h2 className="text-[17px] font-semibold">Recent transactions</h2>
              <p className="text-[13.5px] text-muted-foreground">
                Latest walk-in receipts recorded at the counter
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/sales">View all</Link>
              </Button>
            </div>
          </div>
          {sales.length === 0 ? (
            <div className="m-6 rounded-xl border border-dashed p-8 text-center">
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
            <ul className="mt-4 divide-y">
              {sales.slice(0, 7).map((sale) => (
                <li
                  key={sale.sale_id}
                  className="flex items-center gap-4 px-6 py-4 text-[14.5px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {sale.receipt_no} · Walk-in customer
                    </p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {isSameDay(new Date(sale.sale_date), now)
                        ? `Today, ${formatTime(sale.sale_date)}`
                        : formatDate(sale.sale_date)}{' '}
                      · {PAYMENT_METHOD_LABELS[sale.payment_method] ?? sale.payment_method} · Cashier:{' '}
                      {sale.employee_name}
                    </p>
                  </div>
                  <StatusBadge status={sale.sale_status} />
                  <p className="tabular w-28 text-right text-[15px] font-bold">
                    {formatPeso(sale.total_due)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border bg-card p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              <h2 className="text-[17px] font-semibold">
                Low &amp; out-of-stock variants
              </h2>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link to="/inventory">
                <Boxes className="h-4 w-4" /> Restock
              </Link>
            </Button>
          </div>
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            Calculated live from inventory movements ({lowStock.length} variant
            {lowStock.length === 1 ? '' : 's'} at or below threshold)
          </p>
          {lowStock.length === 0 ? (
            <p className="mt-8 text-center text-[14.5px] text-muted-foreground">
              All active product variants are above their low-stock threshold.
            </p>
          ) : (
            <ul className="mt-4 max-h-[360px] space-y-2.5 overflow-y-auto pr-1">
              {lowStock.slice(0, 12).map((variant) => {
                const threshold = getVariantThreshold(variant.variant_id)
                return (
                  <li
                    key={variant.variant_id}
                    className="flex items-center gap-3 rounded-xl border border-dashed px-3.5 py-3"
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
                      className="h-10 w-10"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold">
                        {variant.product_name}
                      </p>
                      <p className="truncate text-[12.5px] text-muted-foreground">
                        {variant.variant_name} ({variant.sku}) · threshold{' '}
                        {threshold}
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

          <div className="mt-5 flex items-center justify-between rounded-xl bg-muted/60 px-4 py-3 text-[13px]">
            <span className="flex items-center gap-2 font-medium text-muted-foreground">
              <Truck className="h-4 w-4 text-primary" />
              Supplier directory ({vendors.length} registered)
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
  )
}

function RevenueChart({ sales, now }: { sales: DbSale[]; now: Date }) {
  const [hover, setHover] = useState<number | null>(null)

  const days = useMemo(() => {
    const list: { date: Date; revenue: number; count: number }[] = []
    for (let offset = 13; offset >= 0; offset--) {
      const date = new Date(now)
      date.setHours(0, 0, 0, 0)
      date.setDate(date.getDate() - offset)
      list.push({ date, revenue: 0, count: 0 })
    }
    for (const sale of sales) {
      if (sale.sale_status !== 'completed') continue
      const day = list.find((entry) =>
        isSameDay(entry.date, new Date(sale.sale_date)),
      )
      if (day) {
        day.revenue += sale.total_due
        day.count += 1
      }
    }
    return list
  }, [sales, now])

  const width = 680
  const height = 240
  const pad = { top: 18, right: 12, bottom: 30, left: 52 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const max = Math.max(1000, ...days.map((d) => d.revenue))
  const niceMax = Math.ceil(max / 1000) * 1000
  const x = (i: number) => pad.left + (i / (days.length - 1)) * innerW
  const y = (v: number) => pad.top + innerH - (v / niceMax) * innerH
  const line = days
    .map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.revenue)}`)
    .join(' ')
  const area = `${line} L${x(days.length - 1)},${pad.top + innerH} L${x(0)},${pad.top + innerH} Z`
  const ticks = [0, 0.5, 1].map((t) => t * niceMax)
  const active = hover !== null ? days[hover] : null

  return (
    <div className="relative mt-5">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full"
        role="img"
        aria-label="Daily revenue for the last 14 days"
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
              {tick >= 1000 ? `₱${tick / 1000}k` : `₱${tick}`}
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
        {days.map((d, i) => (
          <g key={d.date.toISOString()}>
            {i % 2 === (days.length - 1) % 2 ? (
              <text
                x={x(i)}
                y={height - 7}
                textAnchor="middle"
                className="fill-muted-foreground text-[11px]"
              >
                {d.date.toLocaleDateString('en-PH', {
                  month: 'short',
                  day: 'numeric',
                })}
              </text>
            ) : null}
            <rect
              x={x(i) - innerW / (days.length - 1) / 2}
              y={pad.top}
              width={innerW / (days.length - 1)}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            />
          </g>
        ))}
        {active && hover !== null ? (
          <g pointerEvents="none">
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={pad.top}
              y2={pad.top + innerH}
              stroke="var(--gold)"
            />
            <circle
              cx={x(hover)}
              cy={y(active.revenue)}
              r={5}
              fill="var(--card)"
              stroke="var(--primary)"
              strokeWidth={2.2}
            />
          </g>
        ) : null}
      </svg>
      {active && hover !== null ? (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-lg border bg-popover px-3 py-2 text-[12.5px] shadow-md"
          style={{ left: `${(x(hover) / width) * 100}%` }}
        >
          <p className="font-semibold">{formatPeso(active.revenue)}</p>
          <p className="text-muted-foreground">
            {formatDate(active.date.toISOString())} · {active.count} sale
            {active.count === 1 ? '' : 's'}
          </p>
        </div>
      ) : null}
    </div>
  )
}
