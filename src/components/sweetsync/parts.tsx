import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  getProductSwatch,
  SALE_STATUS_LABELS,
  type DbSaleStatus,
} from '@/lib/fixtures'
import { cn } from '@/lib/utils'

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string
  description?: string
  actions?: React.ReactNode
  eyebrow?: string
}) {
  return (
    <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow ? (
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-gold-deep">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
      ) : null}
    </div>
  )
}

export function StatTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: React.ReactNode
  icon: LucideIcon
  tone?: 'default' | 'gold' | 'warning' | 'success'
}) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-[0_1px_0_hsl(31_42%_88%)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13.5px] font-medium text-muted-foreground">
          {label}
        </p>
        <span
          className={cn(
            'flex h-10 w-10 items-center justify-center rounded-xl',
            tone === 'default' && 'bg-primary-soft text-primary',
            tone === 'gold' && 'bg-accent text-gold-deep',
            tone === 'warning' && 'bg-warning-soft text-warning',
            tone === 'success' && 'bg-success-soft text-success',
          )}
        >
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <p className="tabular mt-2.5 text-[28px] font-bold leading-none tracking-tight sm:text-[30px]">
        {value}
      </p>
      {hint ? (
        <p className="mt-2 text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

const STATUS_STYLES: Record<DbSaleStatus, string> = {
  completed: 'bg-success-soft text-success',
  draft: 'bg-warning-soft text-warning',
  voided: 'bg-muted text-muted-foreground line-through',
}

export function StatusBadge({ status }: { status: DbSaleStatus }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-3 py-1 text-[12.5px] font-semibold',
        STATUS_STYLES[status],
      )}
    >
      {SALE_STATUS_LABELS[status]}
    </span>
  )
}

export function ProductSwatch({
  name,
  categoryId = 1,
  productId = 1,
  photoUrl,
  className,
}: {
  name: string
  categoryId?: number
  productId?: number
  photoUrl?: string | null
  className?: string
}) {
  if (photoUrl) {
    return (
      <span
        className={cn(
          'relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted',
          className,
        )}
      >
        <img
          src={photoUrl}
          alt={name}
          className="h-full w-full object-cover"
        />
      </span>
    )
  }
  const swatch = getProductSwatch(categoryId, productId)
  return (
    <span
      aria-hidden
      style={{ background: swatch }}
      className={cn(
        'relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl text-[15px] font-bold text-primary-deep/85',
        className,
      )}
    >
      <span className="absolute inset-x-2.5 bottom-1.5 h-1 rounded-full bg-white/55" />
      {name
        .split(/\s+/)
        .filter((word) => /^[A-Za-z]/.test(word))
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase())
        .join('')}
    </span>
  )
}

export function StockPill({
  stockQty,
  threshold,
  movementCount = 1,
}: {
  stockQty: number
  threshold: number
  movementCount?: number
}) {
  if (stockQty <= 0) {
    return (
      <span className="inline-flex items-center rounded-full bg-destructive/12 px-2.5 py-0.5 text-[12px] font-semibold text-destructive">
        {movementCount === 0 ? '0 in stock (No movements)' : 'Out of stock'}
      </span>
    )
  }
  if (stockQty <= threshold) {
    return (
      <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-[12px] font-semibold text-warning">
        Low · {stockQty} left
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-success-soft px-2.5 py-0.5 text-[12px] font-semibold text-success">
      {stockQty} in stock
    </span>
  )
}

export function PaginationBar({
  page,
  pageCount,
  totalItems,
  pageSize,
  itemLabel = 'records',
  onPageChange,
}: {
  page: number
  pageCount: number
  totalItems: number
  pageSize: number
  itemLabel?: string
  onPageChange: (nextPage: number) => void
}) {
  if (totalItems <= pageSize && pageCount <= 1) return null
  const safePage = Math.min(Math.max(1, page), Math.max(1, pageCount))
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1
  const end = Math.min(totalItems, safePage * pageSize)

  return (
    <nav
      aria-label={`${itemLabel} pagination`}
      className="flex flex-col gap-2.5 border-t bg-muted/20 px-5 py-3.5 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between print:hidden"
    >
      <span className="tabular">
        Showing <strong className="font-semibold text-foreground">{start}</strong>
        –<strong className="font-semibold text-foreground">{end}</strong> of{' '}
        <strong className="font-semibold text-foreground">{totalItems}</strong>{' '}
        {itemLabel} · Page {safePage} of {Math.max(1, pageCount)}
      </span>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
        >
          <ChevronLeft className="h-4 w-4" /> Previous
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={safePage >= pageCount}
          onClick={() => onPageChange(Math.min(pageCount, safePage + 1))}
        >
          Next <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </nav>
  )
}
