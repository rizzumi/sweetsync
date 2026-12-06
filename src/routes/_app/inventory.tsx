import { useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Boxes,
  Download,
  History,
  Loader2,
  MapPin,
  PackagePlus,
  PackageX,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
  ProductSwatch,
  StatTile,
  StockPill,
} from '@/components/sweetsync/parts'
import { api, type BranchFilter } from '@/lib/api'
import { downloadCsv } from '@/lib/csv'
import {
  MOVEMENT_TYPE_LABELS,
  type DbBranch,
  type DbInventoryMovement,
  type DbProductVariant,
  type MovementType,
} from '@/lib/fixtures'
import {
  formatDateTime,
  formatPeso,
  formatPesoShort,
} from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/inventory')({
  head: () => ({ meta: [{ title: 'Inventory · SweetSync' }] }),
  component: InventoryPage,
})

type StockFilter = 'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
type ModalPreset = 'restock' | 'adjustment' | 'waste'
const STOCK_PAGE_SIZE = 12
const MOVE_PAGE_SIZE = 15

function InventoryPage() {
  const {
    user,
    branchEnabled,
    branches,
    activeBranchId,
    categories,
    products,
    variants,
    movements,
    productPhotos,
    getVariantThreshold,
    setVariantThreshold,
    createMovement,
  } = useSweetSync()

  const isOwner = user?.role === 'owner'
  const showBranchBreakdown =
    branchEnabled && isOwner && activeBranchId === 'all' && branches.length > 0
  const [stockQuery, setStockQuery] = useState('')
  const [categoryId, setCategoryId] = useState<string>('all')
  const [stockFilter, setStockFilter] = useState<StockFilter>('all')
  const [stockPage, setStockPage] = useState(1)

  const [moveProductFilter, setMoveProductFilter] = useState<string>('all')
  const [moveTypeFilter, setMoveTypeFilter] = useState<'all' | MovementType>(
    'all',
  )
  const [moveDateFrom, setMoveDateFrom] = useState('')
  const [moveDateTo, setMoveDateTo] = useState('')
  const [movePage, setMovePage] = useState(1)

  const [showArchivedMovements, setShowArchivedMovements] = useState(false)
  const [archivedMovements, setArchivedMovements] = useState<
    DbInventoryMovement[]
  >([])
  const [archivedMovLoading, setArchivedMovLoading] = useState(false)
  const [archivedMovError, setArchivedMovError] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [modalPreset, setModalPreset] = useState<ModalPreset>('restock')
  const [selectedVariant, setSelectedVariant] =
    useState<DbProductVariant | null>(null)

  const [thresholdVariant, setThresholdVariant] =
    useState<DbProductVariant | null>(null)
  const [thresholdInput, setThresholdInput] = useState('10')

  // Summary metrics calculated purely from actual variant movement totals
  const totalUnits = useMemo(
    () => variants.reduce((sum, v) => sum + v.stock_qty, 0),
    [variants],
  )
  const totalStockValue = useMemo(
    () =>
      variants.reduce(
        (sum, v) => sum + Math.max(0, v.stock_qty) * (v.price ?? 0),
        0,
      ),
    [variants],
  )
  const lowStockCount = useMemo(
    () =>
      variants.filter(
        (v) =>
          v.is_active &&
          v.stock_qty > 0 &&
          v.stock_qty <= getVariantThreshold(v.variant_id),
      ).length,
    [variants, getVariantThreshold],
  )
  const outOfStockCount = useMemo(
    () => variants.filter((v) => v.is_active && v.stock_qty <= 0).length,
    [variants],
  )

  const filteredVariants = useMemo(() => {
    const q = stockQuery.trim().toLowerCase()
    return variants.filter((v) => {
      if (categoryId !== 'all' && String(v.category_id) !== categoryId)
        return false
      const threshold = getVariantThreshold(v.variant_id)
      if (stockFilter === 'in_stock' && v.stock_qty <= threshold) return false
      if (
        stockFilter === 'low_stock' &&
        (v.stock_qty <= 0 || v.stock_qty > threshold)
      )
        return false
      if (stockFilter === 'out_of_stock' && v.stock_qty > 0) return false
      if (!q) return true
      return (
        v.product_name.toLowerCase().includes(q) ||
        v.variant_name.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        v.product_code.toLowerCase().includes(q)
      )
    })
  }, [variants, stockQuery, categoryId, stockFilter, getVariantThreshold])

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      if (
        moveProductFilter !== 'all' &&
        String(m.product_id) !== moveProductFilter
      )
        return false
      if (moveTypeFilter !== 'all' && m.movement_type !== moveTypeFilter)
        return false
      const dateStr = m.movement_date.slice(0, 10)
      if (moveDateFrom && dateStr < moveDateFrom) return false
      if (moveDateTo && dateStr > moveDateTo) return false
      return true
    })
  }, [movements, moveProductFilter, moveTypeFilter, moveDateFrom, moveDateTo])

  const stockPageCount = Math.max(
    1,
    Math.ceil(filteredVariants.length / STOCK_PAGE_SIZE),
  )
  const safeStockPage = Math.min(stockPage, stockPageCount)
  const visibleVariants = filteredVariants.slice(
    (safeStockPage - 1) * STOCK_PAGE_SIZE,
    safeStockPage * STOCK_PAGE_SIZE,
  )

  const movePageCount = Math.max(
    1,
    Math.ceil(filteredMovements.length / MOVE_PAGE_SIZE),
  )
  const safeMovePage = Math.min(movePage, movePageCount)
  const visibleMovements = filteredMovements.slice(
    (safeMovePage - 1) * MOVE_PAGE_SIZE,
    safeMovePage * MOVE_PAGE_SIZE,
  )

  const exportStockCsv = () => {
    downloadCsv(
      `sweetsync-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'SKU',
        'Product Code',
        'Product',
        'Variant',
        'Category',
        'Selling Price',
        'On Hand',
        ...(showBranchBreakdown
          ? branches.map((b) => `${b.branch_name} Stock`)
          : []),
        'Low-Stock Threshold',
        'Movements',
        'Status',
      ],
      filteredVariants.map((v) => [
        v.sku,
        v.product_code,
        v.product_name,
        v.variant_name,
        v.category_name,
        v.price ?? '',
        v.stock_qty,
        ...(showBranchBreakdown
          ? branches.map((b) => v.branch_stocks?.[b.branch_id] ?? 0)
          : []),
        getVariantThreshold(v.variant_id),
        v.movement_count,
        v.is_active ? 'Active' : 'Archived',
      ]),
    )
    toast.success(`Exported ${filteredVariants.length} inventory SKUs to CSV.`)
  }

  const exportMovementsCsv = () => {
    downloadCsv(
      `sweetsync-movements-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Date & Time',
        ...(branchEnabled ? ['Branch'] : []),
        'SKU',
        'Product',
        'Variant',
        'Movement Type',
        'Qty Change',
        'Remarks',
        'Recorded By',
      ],
      filteredMovements.map((m) => [
        formatDateTime(m.movement_date),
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
    toast.success(
      `Exported ${filteredMovements.length} stock movement records to CSV.`,
    )
  }

  const fetchArchivedMovements = async () => {
    setArchivedMovLoading(true)
    setArchivedMovError(null)
    try {
      const res = await api.movements({ branch_id: 'all', test_data: 'only' })
      setArchivedMovements(res.movements)
    } catch (err) {
      setArchivedMovError(
        err instanceof Error
          ? err.message
          : 'Unable to load archived test movements.',
      )
    } finally {
      setArchivedMovLoading(false)
    }
  }

  const toggleArchivedMovements = (checked: boolean) => {
    setShowArchivedMovements(checked)
    if (checked) {
      void fetchArchivedMovements()
    }
  }

  const openMovementModal = (
    preset: ModalPreset,
    variant: DbProductVariant | null = null,
  ) => {
    setModalPreset(preset)
    setSelectedVariant(variant ?? variants[0] ?? null)
    setModalOpen(true)
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Catalog · Stock Ledger"
        title="Inventory Management"
        actions={
          <>
            <Button variant="outline" onClick={exportStockCsv}>
              <Download className="h-4 w-4" /> Export Stock CSV
            </Button>
            <Button
              variant="outline"
              onClick={() => openMovementModal('waste')}
            >
              <Trash2 className="h-4 w-4 text-destructive" /> Record Waste /
              Damage
            </Button>
            {isOwner ? (
              <Button
                variant="outline"
                onClick={() => openMovementModal('adjustment')}
              >
                <SlidersHorizontal className="h-4 w-4" /> Adjust Quantity
              </Button>
            ) : null}
            <Button onClick={() => openMovementModal('restock')}>
              <PackagePlus className="h-4 w-4" /> Receive / Restock
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        <StatTile
          label="Total stock on hand"
          value={`${totalUnits} units`}
          hint={`Derived from ${movements.length} movement record${movements.length === 1 ? '' : 's'}`}
          icon={Boxes}
        />
        <StatTile
          label="Estimated retail value"
          value={formatPesoShort(totalStockValue)}
          hint="Sum of on-hand units × variant selling price"
          icon={Wallet}
          tone="gold"
        />
        <StatTile
          label="Low-stock variants"
          value={String(lowStockCount)}
          hint="Above 0 and at or below threshold"
          icon={AlertTriangle}
          tone="warning"
        />
        <StatTile
          label="Out-of-stock variants"
          value={String(outOfStockCount)}
          hint="0 units on hand · needs production or restock"
          icon={PackageX}
          tone="warning"
        />
      </div>

      <Tabs defaultValue="levels" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 bg-secondary p-1 sm:inline-flex sm:h-11 sm:w-auto">
          <TabsTrigger
            value="levels"
            className="px-2 py-2 text-[12px] sm:px-4 sm:text-[14px]"
          >
            <Boxes className="h-4 w-4 shrink-0" />
            <span className="truncate">Stock Levels ({variants.length})</span>
          </TabsTrigger>
          <TabsTrigger
            value="movements"
            className="px-2 py-2 text-[12px] sm:px-4 sm:text-[14px]"
          >
            <History className="h-4 w-4 shrink-0" />
            <span className="truncate">Movements ({movements.length})</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="levels">
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex flex-col gap-2.5 border-b p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative min-w-0 flex-1 lg:max-w-md">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={stockQuery}
                  onChange={(e) => {
                    setStockQuery(e.target.value)
                    setStockPage(1)
                  }}
                  placeholder="Search SKU, product, or pack size…"
                  aria-label="Search inventory variants"
                  className="w-full pl-10"
                />
              </div>
              <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:w-auto lg:items-center">
                <Select
                  value={categoryId}
                  onValueChange={(v) => {
                    setCategoryId(v)
                    setStockPage(1)
                  }}
                >
                  <SelectTrigger
                    className="h-10 w-full min-w-0 lg:w-44"
                    aria-label="Category"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {categories.map((c) => (
                      <SelectItem
                        key={c.category_id}
                        value={String(c.category_id)}
                      >
                        {c.category_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={stockFilter}
                  onValueChange={(v) => {
                    setStockFilter(v as StockFilter)
                    setStockPage(1)
                  }}
                >
                  <SelectTrigger
                    className="h-10 w-full min-w-0 lg:w-48"
                    aria-label="Stock status"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All stock levels</SelectItem>
                    <SelectItem value="in_stock">Healthy stock</SelectItem>
                    <SelectItem value="low_stock">Low stock</SelectItem>
                    <SelectItem value="out_of_stock">Out of stock</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {filteredVariants.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-[15.5px] font-semibold">
                  No product variants match your filter.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Product &amp; Variant</TableHead>
                    <TableHead>SKU</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead>Stock Level</TableHead>
                    <TableHead className="text-center">Threshold</TableHead>
                    <TableHead className="pr-5 text-right">
                      Quick Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleVariants.map((variant) => {
                    const threshold = getVariantThreshold(variant.variant_id)
                    const maxBar = Math.max(threshold * 3, variant.stock_qty, 10)
                    return (
                      <TableRow key={variant.variant_id}>
                        <TableCell className="pl-5">
                          <div className="flex items-center gap-3">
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
                            <div>
                              <p className="font-semibold">
                                {variant.product_name}
                              </p>
                              <p className="text-[13px] text-muted-foreground">
                                {variant.variant_name} · {variant.category_name}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-[13px]">
                          {variant.sku}
                        </TableCell>
                        <TableCell className="tabular text-right font-semibold">
                          {variant.price !== null
                            ? formatPeso(variant.price)
                            : '—'}
                        </TableCell>
                        <TableCell className="min-w-[210px]">
                          <div className="flex items-center justify-between gap-2">
                            <StockPill
                              stockQty={variant.stock_qty}
                              threshold={threshold}
                              movementCount={variant.movement_count}
                            />
                            <span className="text-[12px] text-muted-foreground">
                              {variant.movement_count} move
                              {variant.movement_count === 1 ? '' : 's'}
                            </span>
                          </div>
                          <Progress
                            value={Math.min(
                              100,
                              (Math.max(0, variant.stock_qty) / maxBar) * 100,
                            )}
                            className="mt-2 h-2"
                          />
                          {showBranchBreakdown ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {branches.map((b) => (
                                <span
                                  key={b.branch_id}
                                  className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted-foreground"
                                >
                                  {b.branch_code}:{' '}
                                  {variant.branch_stocks?.[b.branch_id] ?? 0}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setThresholdVariant(variant)
                              setThresholdInput(String(threshold))
                            }}
                            className="rounded-lg border bg-muted/50 px-2.5 py-1 text-[13px] font-medium hover:bg-accent"
                          >
                            ≤ {threshold}
                          </button>
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                openMovementModal('restock', variant)
                              }
                            >
                              <PackagePlus className="h-3.5 w-3.5" /> Restock
                            </Button>
                            {isOwner ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  openMovementModal('adjustment', variant)
                                }
                              >
                                Adjust
                              </Button>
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
              page={safeStockPage}
              pageCount={stockPageCount}
              totalItems={filteredVariants.length}
              pageSize={STOCK_PAGE_SIZE}
              itemLabel="variants"
              onPageChange={setStockPage}
            />
          </div>
        </TabsContent>

        <TabsContent value="movements">
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="grid grid-cols-1 gap-2.5 border-b p-3.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
              <Select
                value={moveProductFilter}
                onValueChange={(v) => {
                  setMoveProductFilter(v)
                  setMovePage(1)
                }}
              >
                <SelectTrigger
                  className="h-10 w-full min-w-0 sm:w-56"
                  aria-label="Product"
                >
                  <SelectValue placeholder="All products" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All products</SelectItem>
                  {products.map((p) => (
                    <SelectItem
                      key={p.product_id}
                      value={String(p.product_id)}
                    >
                      {p.product_code} · {p.product_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={moveTypeFilter}
                onValueChange={(v) => {
                  setMoveTypeFilter(v as 'all' | MovementType)
                  setMovePage(1)
                }}
              >
                <SelectTrigger
                  className="h-10 w-full min-w-0 sm:w-52"
                  aria-label="Movement type"
                >
                  <SelectValue placeholder="All movement types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All movement types</SelectItem>
                  {(
                    Object.keys(MOVEMENT_TYPE_LABELS) as MovementType[]
                  ).map((t) => (
                    <SelectItem key={t} value={t}>
                      {MOVEMENT_TYPE_LABELS[t]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 sm:flex sm:w-auto">
                <Input
                  type="date"
                  value={moveDateFrom}
                  onChange={(e) => {
                    setMoveDateFrom(e.target.value)
                    setMovePage(1)
                  }}
                  aria-label="From date"
                  className="w-full min-w-0 sm:w-40"
                />
                <span className="text-[13px] text-muted-foreground">to</span>
                <Input
                  type="date"
                  value={moveDateTo}
                  onChange={(e) => {
                    setMoveDateTo(e.target.value)
                    setMovePage(1)
                  }}
                  aria-label="To date"
                  className="w-full min-w-0 sm:w-40"
                />
              </div>

              {(moveProductFilter !== 'all' ||
                moveTypeFilter !== 'all' ||
                moveDateFrom ||
                moveDateTo) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-self-start"
                  onClick={() => {
                    setMoveProductFilter('all')
                    setMoveTypeFilter('all')
                    setMoveDateFrom('')
                    setMoveDateTo('')
                    setMovePage(1)
                  }}
                >
                  Clear filters
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="sm:ml-auto"
                disabled={!filteredMovements.length}
                onClick={exportMovementsCsv}
              >
                <Download className="h-3.5 w-3.5" /> Export Movements CSV
              </Button>
            </div>

            {filteredMovements.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <History className="mx-auto h-9 w-9 text-muted-foreground/60" />
                <p className="mt-3 text-[16px] font-semibold">
                  No inventory movements recorded yet
                </p>
                <p className="mt-1 text-[14px] text-muted-foreground">
                  Use Receive / Restock to record opening or production stock
                  into the MySQL <code>inventory_movement</code> table.
                </p>
                <Button
                  onClick={() => openMovementModal('restock')}
                  className="mt-5"
                >
                  <PackagePlus /> Record First Stock Movement
                </Button>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Date &amp; Time</TableHead>
                    <TableHead>Product Variant</TableHead>
                    <TableHead>Movement Type</TableHead>
                    <TableHead className="text-right">Qty Change</TableHead>
                    <TableHead>Reason / Remarks</TableHead>
                    <TableHead className="pr-5">Recorded By</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleMovements.map((m) => {
                    const positive = m.qty_change > 0
                    return (
                      <TableRow key={m.movement_id}>
                        <TableCell className="pl-5 text-[13.5px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{formatDateTime(m.movement_date)}</span>
                            {showBranchBreakdown && m.branch_code ? (
                              <span className="rounded border bg-muted/60 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-foreground">
                                {m.branch_code}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <p className="font-semibold">{m.product_name}</p>
                          <p className="text-[12.5px] text-muted-foreground">
                            {m.variant_name} ·{' '}
                            <span className="font-mono">{m.sku}</span>
                          </p>
                        </TableCell>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-[12.5px] font-semibold text-secondary-foreground">
                            {MOVEMENT_TYPE_LABELS[m.movement_type] ??
                              m.movement_type}
                          </span>
                        </TableCell>
                        <TableCell className="tabular text-right">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 font-bold',
                              positive ? 'text-success' : 'text-destructive',
                            )}
                          >
                            {positive ? (
                              <ArrowUpRight className="h-4 w-4" />
                            ) : (
                              <ArrowDownRight className="h-4 w-4" />
                            )}
                            {positive ? `+${m.qty_change}` : m.qty_change}
                          </span>
                        </TableCell>
                        <TableCell className="max-w-[260px] truncate">
                          {m.remarks || (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="pr-5 text-[13.5px]">
                          {m.employee_name}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
            <PaginationBar
              page={safeMovePage}
              pageCount={movePageCount}
              totalItems={filteredMovements.length}
              pageSize={MOVE_PAGE_SIZE}
              itemLabel="movements"
              onPageChange={setMovePage}
            />
          </div>

          {isOwner && branchEnabled ? (
            <section
              aria-label="Archived and test inventory movements"
              className="mt-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-3">
                <div>
                  <p className="text-[13.5px] font-semibold">
                    Archived &amp; Xendit Test Movements (Owner Read-Only)
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    Off by default. Preserved historical test stock movements
                    and Xendit Test Mode deductions never affect live branch
                    stock totals.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {showArchivedMovements ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={archivedMovLoading}
                      onClick={() => void fetchArchivedMovements()}
                    >
                      {archivedMovLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Refresh
                    </Button>
                  ) : null}
                  <label className="flex items-center gap-2 text-[13px] font-medium">
                    <Switch
                      checked={showArchivedMovements}
                      onCheckedChange={toggleArchivedMovements}
                    />
                    View archived test movements
                  </label>
                </div>
              </div>

              {showArchivedMovements ? (
                <div className="overflow-hidden rounded-xl border border-warning/35 bg-card">
                  <div className="border-b border-warning/25 bg-warning-soft/40 px-4 py-3 text-[12.5px] text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      Read-only test ledger ({archivedMovements.length} record
                      {archivedMovements.length === 1 ? '' : 's'}):
                    </span>{' '}
                    Excluded from live Cabiao and Pampanga stock on hand.
                  </div>
                  {archivedMovLoading ? (
                    <div className="flex items-center justify-center gap-2 px-6 py-10 text-[13.5px] text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" /> Loading
                      archived test movements…
                    </div>
                  ) : archivedMovError ? (
                    <div className="px-6 py-8 text-center text-[13.5px] text-destructive">
                      {archivedMovError}
                    </div>
                  ) : archivedMovements.length === 0 ? (
                    <div className="px-6 py-10 text-center text-[13.5px] text-muted-foreground">
                      No archived or Xendit test movements recorded.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="pl-5">Date &amp; Time</TableHead>
                          <TableHead>Classification</TableHead>
                          <TableHead>Product Variant</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="pr-5">Remarks</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {archivedMovements.slice(0, 200).map((m) => {
                          const positive = m.qty_change > 0
                          return (
                            <TableRow key={`arch-mov-${m.movement_id}`}>
                              <TableCell className="pl-5 text-[13px]">
                                {formatDateTime(m.movement_date)}
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex rounded-full border border-warning/40 bg-warning-soft/50 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                                  {m.branch_name ?? 'Unassigned · Legacy Test'}
                                </span>
                              </TableCell>
                              <TableCell>
                                <p className="font-semibold">{m.product_name}</p>
                                <p className="text-[12px] text-muted-foreground">
                                  {m.variant_name} ·{' '}
                                  <span className="font-mono">{m.sku}</span>
                                </p>
                              </TableCell>
                              <TableCell>
                                <span className="inline-flex items-center rounded-full bg-secondary px-2.5 py-0.5 text-[12px] font-semibold text-secondary-foreground">
                                  {MOVEMENT_TYPE_LABELS[m.movement_type] ??
                                    m.movement_type}
                                </span>
                              </TableCell>
                              <TableCell className="tabular text-right font-bold">
                                <span
                                  className={
                                    positive
                                      ? 'text-success'
                                      : 'text-destructive'
                                  }
                                >
                                  {positive
                                    ? `+${m.qty_change}`
                                    : m.qty_change}
                                </span>
                              </TableCell>
                              <TableCell className="max-w-[260px] truncate pr-5 text-[13px] text-muted-foreground">
                                {m.remarks || '—'}
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  )}
                </div>
              ) : null}
            </section>
          ) : null}
        </TabsContent>
      </Tabs>

      <MovementFormDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        preset={modalPreset}
        isOwner={isOwner}
        branchEnabled={branchEnabled}
        branches={branches}
        activeBranchId={activeBranchId}
        userBranchId={user?.branchId ?? null}
        userBranchName={user?.branchName ?? null}
        initialVariant={selectedVariant}
        variants={variants}
        onSave={async (input) => {
          await createMovement(input)
          toast.success('Inventory movement recorded in MySQL.')
        }}
      />

      <Dialog
        open={Boolean(thresholdVariant)}
        onOpenChange={(open) => !open && setThresholdVariant(null)}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Low-stock threshold</DialogTitle>
            <DialogDescription>
              Set the alert threshold for{' '}
              <span className="font-semibold text-foreground">
                {thresholdVariant?.product_name} (
                {thresholdVariant?.variant_name})
              </span>
              . Stored locally until the proposed{' '}
              <code>product_variant.low_stock_threshold</code> column is added.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="thresh-val">Alert when stock is at or below</Label>
            <Input
              id="thresh-val"
              type="number"
              min={0}
              max={9999}
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setThresholdVariant(null)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (thresholdVariant) {
                  setVariantThreshold(
                    thresholdVariant.variant_id,
                    Number(thresholdInput) || 0,
                  )
                  toast.success('Low-stock threshold updated.')
                  setThresholdVariant(null)
                }
              }}
            >
              Save threshold
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function MovementFormDialog({
  open,
  onOpenChange,
  preset,
  isOwner,
  branchEnabled,
  branches,
  activeBranchId,
  userBranchId,
  userBranchName,
  initialVariant,
  variants,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  preset: ModalPreset
  isOwner: boolean
  branchEnabled: boolean
  branches: DbBranch[]
  activeBranchId: BranchFilter
  userBranchId: number | null
  userBranchName: string | null
  initialVariant: DbProductVariant | null
  variants: DbProductVariant[]
  onSave: (input: {
    variant_id: number
    branch_id?: number
    movement_type: Exclude<MovementType, 'sale'>
    qty_change: number
    remarks?: string | null
  }) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-[620px] sm:max-w-[620px]">
        <DialogHeader>
          <DialogTitle>
            {preset === 'restock'
              ? 'Receive / Restock Inventory'
              : preset === 'waste'
                ? 'Record Damaged or Wasted Items'
                : 'Adjust Inventory Quantity'}
          </DialogTitle>
          <DialogDescription>
            Creates an immutable record in the MySQL{' '}
            <code>inventory_movement</code> table and updates calculated stock.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <MovementFormBody
            key={`${preset}-${initialVariant?.variant_id ?? 'default'}-${String(activeBranchId)}`}
            preset={preset}
            isOwner={isOwner}
            branchEnabled={branchEnabled}
            branches={branches}
            activeBranchId={activeBranchId}
            userBranchId={userBranchId}
            userBranchName={userBranchName}
            initialVariant={initialVariant}
            variants={variants}
            onOpenChange={onOpenChange}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function MovementFormBody({
  preset,
  isOwner,
  branchEnabled,
  branches,
  activeBranchId,
  userBranchId,
  userBranchName,
  initialVariant,
  variants,
  onOpenChange,
  onSave,
}: {
  preset: ModalPreset
  isOwner: boolean
  branchEnabled: boolean
  branches: DbBranch[]
  activeBranchId: BranchFilter
  userBranchId: number | null
  userBranchName: string | null
  initialVariant: DbProductVariant | null
  variants: DbProductVariant[]
  onOpenChange: (open: boolean) => void
  onSave: (input: {
    variant_id: number
    branch_id?: number
    movement_type: Exclude<MovementType, 'sale'>
    qty_change: number
    remarks?: string | null
  }) => Promise<void>
}) {
  const target = initialVariant ?? variants[0]
  const [branchId, setBranchId] = useState<string>(() => {
    if (!branchEnabled) return ''
    if (isOwner) {
      return typeof activeBranchId === 'number' ? String(activeBranchId) : ''
    }
    return userBranchId ? String(userBranchId) : ''
  })
  const [variantId, setVariantId] = useState<string>(
    () => String(target?.variant_id ?? 1),
  )
  const [movementType, setMovementType] = useState<
    Exclude<MovementType, 'sale'>
  >(() =>
    preset === 'restock'
      ? 'restock'
      : preset === 'waste'
        ? 'waste'
        : isOwner
          ? 'adjustment'
          : 'restock',
  )
  const [direction, setDirection] = useState<'add' | 'deduct'>(() =>
    preset === 'waste' ? 'deduct' : 'add',
  )
  const [qty, setQty] = useState(() => (preset === 'restock' ? '20' : '1'))
  const [remarks, setRemarks] = useState(() =>
    preset === 'restock' ? 'Kitchen batch / supplier restock' : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)

  const resolvedBranchId = branchEnabled
    ? isOwner
      ? branchId
        ? Number(branchId)
        : null
      : userBranchId
    : null
  const resolvedBranchName =
    branches.find((b) => b.branch_id === resolvedBranchId)?.branch_name ??
    userBranchName ??
    null

  const getBranchStock = (v: DbProductVariant): number | null => {
    if (!branchEnabled) return v.stock_qty
    if (resolvedBranchId === null) return isOwner ? null : v.stock_qty
    if (v.branch_stocks) return v.branch_stocks[resolvedBranchId] ?? 0
    return v.stock_qty
  }

  const selected = variants.find((v) => String(v.variant_id) === variantId)
  const selectedStock = selected ? getBranchStock(selected) : null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError(null)
    if (branchEnabled && !resolvedBranchId) {
      setError('Select Cabiao Branch or Pampanga Branch first.')
      return
    }
    const parsedQty = Math.round(Number(qty))
    if (!parsedQty || parsedQty <= 0) {
      setError('Enter a positive quantity.')
      return
    }
    const isAlwaysPositive = ['opening', 'production', 'restock', 'return'].includes(
      movementType,
    )
    const isAlwaysNegative = movementType === 'waste'
    const signedQty = isAlwaysPositive
      ? parsedQty
      : isAlwaysNegative
        ? -parsedQty
        : direction === 'add'
          ? parsedQty
          : -parsedQty

    if (
      (movementType === 'waste' || movementType === 'adjustment') &&
      !remarks.trim()
    ) {
      setError('A reason / remark is required for waste and stock adjustments.')
      return
    }

    if (signedQty < 0 && selectedStock !== null && selectedStock + signedQty < 0) {
      const loc = resolvedBranchName ? ` at ${resolvedBranchName}` : ''
      setError(
        `Insufficient stock${loc} for this deduction. Current stock is ${selectedStock} units.`,
      )
      return
    }

    submittingRef.current = true
    setSaving(true)
    try {
      await onSave({
        variant_id: Number(variantId),
        branch_id: resolvedBranchId ?? undefined,
        movement_type: movementType,
        qty_change: signedQty,
        remarks: remarks.trim() || null,
      })
      onOpenChange(false)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to record stock movement.',
      )
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
          {branchEnabled ? (
            <div className="space-y-1.5">
              <Label htmlFor="move-branch">Branch *</Label>
              {isOwner ? (
                <Select value={branchId} onValueChange={setBranchId}>
                  <SelectTrigger id="move-branch" className="h-10.5 w-full">
                    <SelectValue placeholder="Select branch (Cabiao or Pampanga)" />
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
              ) : (
                <div className="flex h-10.5 items-center gap-2 rounded-lg border bg-muted/40 px-3 text-[13.5px] font-medium">
                  <MapPin className="h-4 w-4 text-primary" />
                  <span>{userBranchName ?? 'Assigned branch'}</span>
                </div>
              )}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="move-variant">Product Variant (SKU) *</Label>
            <Select value={variantId} onValueChange={setVariantId}>
              <SelectTrigger id="move-variant" className="h-10.5 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {variants.map((v) => {
                  const st = getBranchStock(v)
                  return (
                    <SelectItem key={v.variant_id} value={String(v.variant_id)}>
                      {v.sku} · {v.product_name} ({v.variant_name})
                      {st !== null ? ` — On hand: ${st}` : ''}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="move-type">Movement type *</Label>
              <Select
                value={movementType}
                onValueChange={(val) =>
                  setMovementType(val as Exclude<MovementType, 'sale'>)
                }
              >
                <SelectTrigger id="move-type" className="h-10.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="restock">
                    Restock (Supplier / Delivery)
                  </SelectItem>
                  <SelectItem value="production">
                    Kitchen Production Run
                  </SelectItem>
                  {isOwner ? (
                    <SelectItem value="opening">
                      Opening Stock Balance (Owner)
                    </SelectItem>
                  ) : null}
                  {isOwner ? (
                    <SelectItem value="adjustment">
                      Manual Stock Adjustment (Owner)
                    </SelectItem>
                  ) : null}
                  <SelectItem value="waste">Damaged / Wasted Items</SelectItem>
                  <SelectItem value="return">Customer / Item Return</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="move-qty">Quantity (units) *</Label>
              <Input
                id="move-qty"
                type="number"
                min={1}
                max={10000}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                required
                className="tabular"
              />
            </div>
          </div>

          {movementType === 'adjustment' ? (
            <div className="space-y-1.5">
              <Label>Adjustment direction</Label>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => setDirection('add')}
                  className={cn(
                    'rounded-lg py-2 text-[13.5px] font-semibold transition-colors',
                    direction === 'add'
                      ? 'bg-card text-success shadow-xs'
                      : 'text-muted-foreground',
                  )}
                >
                  + Add units to stock
                </button>
                <button
                  type="button"
                  onClick={() => setDirection('deduct')}
                  className={cn(
                    'rounded-lg py-2 text-[13.5px] font-semibold transition-colors',
                    direction === 'deduct'
                      ? 'bg-card text-destructive shadow-xs'
                      : 'text-muted-foreground',
                  )}
                >
                  − Deduct units from stock
                </button>
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="move-remarks">
              Reason / Remarks{' '}
              {movementType === 'waste' || movementType === 'adjustment'
                ? '*'
                : '(optional)'}
            </Label>
            <Textarea
              id="move-remarks"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={255}
              rows={2}
              placeholder={
                movementType === 'waste'
                  ? 'e.g. Damaged packaging during sealing'
                  : 'e.g. Morning kitchen production batch'
              }
            />
          </div>

          {selected ? (
            <div className="rounded-xl border bg-muted/40 px-4 py-3 text-[13.5px]">
              {selectedStock === null ? (
                <span>
                  Select <strong>Cabiao Branch</strong> or{' '}
                  <strong>Pampanga Branch</strong> above to view that
                  branch&apos;s current stock on hand.
                </span>
              ) : (
                <>
                  Current stock
                  {resolvedBranchName ? ` at ${resolvedBranchName}` : ''} for{' '}
                  <span className="font-semibold">
                    {selected.product_name} ({selected.variant_name})
                  </span>
                  : <span className="font-bold">{selectedStock} units</span>
                </>
              )}
            </div>
          ) : null}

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
            <Button
              type="submit"
              disabled={saving || (branchEnabled && !resolvedBranchId)}
            >
              {saving ? <Loader2 className="animate-spin" /> : null}
              Record movement
            </Button>
          </DialogFooter>
        </form>
  )
}
