import { useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  Archive,
  Candy,
  CheckCircle2,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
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
  PageHeader,
  PaginationBar,
  ProductSwatch,
  StatTile,
  StockPill,
} from '@/components/sweetsync/parts'
import type { DbProduct, DbProductVariant } from '@/lib/fixtures'
import { formatPeso } from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/products')({
  head: () => ({ meta: [{ title: 'Products · SweetSync' }] }),
  component: ProductsPage,
})

type StatusFilter = 'all' | 'active' | 'inactive'
const PRODUCTS_PAGE_SIZE = 8

function ProductsPage() {
  const {
    user,
    branchEnabled,
    branches,
    activeBranchId,
    categories,
    products,
    variants,
    productPhotos,
    getVariantThreshold,
    saveProduct,
    uploadProductPhoto,
    deleteProductPhoto,
    saveVariant,
    uploadVariantPhoto,
    deleteVariantPhoto,
    toggleVariant,
  } = useSweetSync()

  const isOwner = user?.role === 'owner'
  const showBranchBreakdown =
    branchEnabled && isOwner && activeBranchId === 'all' && branches.length > 0
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState<number | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)

  const [productModalOpen, setProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<DbProduct | null>(null)

  const [variantModalOpen, setVariantModalOpen] = useState(false)
  const [variantParentProduct, setVariantParentProduct] =
    useState<DbProduct | null>(null)
  const [editingVariant, setEditingVariant] =
    useState<DbProductVariant | null>(null)

  const [confirmToggle, setConfirmToggle] = useState<{
    variant: DbProductVariant
    nextActive: boolean
  } | null>(null)
  const [toggleBusy, setToggleBusy] = useState(false)

  const variantsByProduct = useMemo(() => {
    const map = new Map<number, DbProductVariant[]>()
    for (const v of variants) {
      const list = map.get(v.product_id) ?? []
      list.push(v)
      map.set(v.product_id, list)
    }
    return map
  }, [variants])

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter((p) => {
      if (categoryId !== 'all' && p.category_id !== categoryId) return false
      const pVars = variantsByProduct.get(p.product_id) ?? []
      if (statusFilter === 'active' && !pVars.some((v) => v.is_active))
        return false
      if (statusFilter === 'inactive' && !pVars.some((v) => !v.is_active))
        return false
      if (!q) return true
      return (
        p.product_name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q) ||
        pVars.some(
          (v) =>
            v.sku.toLowerCase().includes(q) ||
            v.variant_name.toLowerCase().includes(q),
        )
      )
    })
  }, [products, variantsByProduct, categoryId, statusFilter, query])

  const activeVariantsCount = variants.filter((v) => v.is_active).length
  const inactiveVariantsCount = variants.length - activeVariantsCount
  const pageCount = Math.max(
    1,
    Math.ceil(filteredProducts.length / PRODUCTS_PAGE_SIZE),
  )
  const safePage = Math.min(page, pageCount)
  const visibleProducts = filteredProducts.slice(
    (safePage - 1) * PRODUCTS_PAGE_SIZE,
    safePage * PRODUCTS_PAGE_SIZE,
  )

  const handleConfirmToggle = async () => {
    if (!confirmToggle) return
    setToggleBusy(true)
    try {
      await toggleVariant(
        confirmToggle.variant.variant_id,
        confirmToggle.nextActive,
      )
      toast.success(
        `${confirmToggle.variant.product_name} (${confirmToggle.variant.variant_name}) ${
          confirmToggle.nextActive ? 'activated' : 'deactivated'
        }.`,
      )
      setConfirmToggle(null)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to update variant status.',
      )
    } finally {
      setToggleBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Catalog · Products & SKUs"
        title="Products Management"
        actions={
          isOwner ? (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  setVariantParentProduct(products[0] ?? null)
                  setEditingVariant(null)
                  setVariantModalOpen(true)
                }}
              >
                <Tag /> Add Variant / SKU
              </Button>
              <Button
                onClick={() => {
                  setEditingProduct(null)
                  setProductModalOpen(true)
                }}
              >
                <Plus /> Add Product
              </Button>
            </>
          ) : (
            <span className="rounded-lg border bg-card px-3.5 py-2 text-[13px] text-muted-foreground">
              View-only catalog · Owner required for edits
            </span>
          )
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <StatTile
          label="Catalog products"
          value={String(products.length)}
          hint={`Across ${categories.length} categories in MySQL`}
          icon={Candy}
        />
        <StatTile
          label="Active variants (SKUs)"
          value={String(activeVariantsCount)}
          hint="Sellable at the POS counter"
          icon={CheckCircle2}
          tone="success"
        />
        <StatTile
          label="Archived / Inactive variants"
          value={String(inactiveVariantsCount)}
          hint="Hidden from counter ordering"
          icon={Layers}
          tone="gold"
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
            placeholder="Search product, code, SKU, or variant…"
            aria-label="Search products"
            className="w-full pl-10"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              setCategoryId('all')
              setPage(1)
            }}
            className={cn(
              'rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors sm:px-3.5 sm:py-2 sm:text-[13.5px]',
              categoryId === 'all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'bg-background text-muted-foreground hover:text-foreground',
            )}
          >
            All Categories ({products.length})
          </button>
          {categories.map((cat) => {
            const count = products.filter(
              (p) => p.category_id === cat.category_id,
            ).length
            return (
              <button
                key={cat.category_id}
                type="button"
                onClick={() => {
                  setCategoryId(cat.category_id)
                  setPage(1)
                }}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors sm:px-3.5 sm:py-2 sm:text-[13.5px]',
                  categoryId === cat.category_id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {cat.category_name} ({count})
              </button>
            )
          })}
          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v as StatusFilter)
              setPage(1)
            }}
          >
            <SelectTrigger
              className="h-10 w-full min-w-0 sm:w-44"
              aria-label="Variant status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Has active variants</SelectItem>
              <SelectItem value="inactive">Has inactive variants</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-12 text-center">
          <p className="text-[16px] font-semibold">
            No products match your current filter.
          </p>
          <p className="mt-1 text-[14px] text-muted-foreground">
            Try clearing the search query or selecting a different category.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
        <div className="grid gap-3.5 sm:gap-4 md:grid-cols-2">
          {visibleProducts.map((product) => {
            const pVariants = variantsByProduct.get(product.product_id) ?? []
            const photoUrl =
              product.photo_url ?? productPhotos[product.product_id] ?? null
            return (
              <article
                key={product.product_id}
                className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card p-4 shadow-xs sm:p-5"
              >
                <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap sm:gap-4">
                  <ProductSwatch
                    name={product.product_name}
                    categoryId={product.category_id}
                    productId={product.product_id}
                    photoUrl={photoUrl}
                    className="h-13 w-13 text-[16px] sm:h-16 sm:w-16 sm:text-[18px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="rounded-md bg-secondary px-2 py-0.5 font-mono text-[11.5px] font-semibold text-secondary-foreground sm:text-[12px]">
                        {product.product_code}
                      </span>
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-gold-deep sm:text-[12px]">
                        {product.category_name}
                      </span>
                    </div>
                    <h2 className="mt-1 truncate text-[16.5px] font-bold sm:text-[18px]">
                      {product.product_name}
                    </h2>
                    {product.description ? (
                      <p className="mt-0.5 text-[13px] text-muted-foreground sm:text-[13.5px]">
                        {product.description}
                      </p>
                    ) : null}
                  </div>
                  {isOwner ? (
                    <div className="flex w-full shrink-0 items-center justify-end gap-1.5 sm:w-auto">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setEditingProduct(product)
                          setProductModalOpen(true)
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setVariantParentProduct(product)
                          setEditingVariant(null)
                          setVariantModalOpen(true)
                        }}
                      >
                        <Plus className="h-3.5 w-3.5" /> Variant
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 divide-y rounded-xl border bg-background/50">
                  {pVariants.length === 0 ? (
                    <p className="px-4 py-3 text-[13.5px] text-muted-foreground">
                      No variants created for this product yet.
                    </p>
                  ) : (
                    pVariants.map((variant) => {
                      const threshold = getVariantThreshold(variant.variant_id)
                      const variantDisplayPhoto =
                        variant.photo_url ?? photoUrl
                      return (
                        <div
                          key={variant.variant_id}
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[14px]',
                            !variant.is_active && 'opacity-60',
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <ProductSwatch
                              name={variant.variant_name}
                              categoryId={variant.category_id}
                              productId={variant.variant_id}
                              photoUrl={variantDisplayPhoto}
                              className="h-11 w-11 shrink-0 rounded-lg text-[13px]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold">
                                  {variant.variant_name}
                                </span>
                                <span className="font-mono text-[12px] text-muted-foreground">
                                  {variant.sku}
                                </span>
                                {variant.photo_url ? (
                                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10.5px] font-semibold text-primary">
                                    SKU photo
                                  </span>
                                ) : null}
                                {!variant.is_active ? (
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                    Archived
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2">
                                <span className="tabular text-[15px] font-bold text-primary-deep">
                                  {variant.price !== null
                                    ? formatPeso(variant.price)
                                    : 'No price'}
                                </span>
                                <StockPill
                                  stockQty={variant.stock_qty}
                                  threshold={threshold}
                                  movementCount={variant.movement_count}
                                />
                                {showBranchBreakdown ? (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {branches.map((b) => (
                                      <span
                                        key={b.branch_id}
                                        className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted-foreground"
                                      >
                                        {b.branch_code}:{' '}
                                        {variant.branch_stocks?.[b.branch_id] ??
                                          0}
                                      </span>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>

                          {isOwner ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Edit variant ${variant.variant_name}`}
                                onClick={() => {
                                  setVariantParentProduct(product)
                                  setEditingVariant(variant)
                                  setVariantModalOpen(true)
                                }}
                              >
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={
                                  variant.is_active
                                    ? `Deactivate ${variant.variant_name}`
                                    : `Activate ${variant.variant_name}`
                                }
                                onClick={() =>
                                  setConfirmToggle({
                                    variant,
                                    nextActive: !variant.is_active,
                                  })
                                }
                              >
                                <Archive
                                  className={cn(
                                    'h-4 w-4',
                                    variant.is_active
                                      ? 'text-muted-foreground'
                                      : 'text-success',
                                  )}
                                />
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      )
                    })
                  )}
                </div>
              </article>
            )
          })}
        </div>
        <div className="overflow-hidden rounded-xl border bg-card">
          <PaginationBar
            page={safePage}
            pageCount={pageCount}
            totalItems={filteredProducts.length}
            pageSize={PRODUCTS_PAGE_SIZE}
            itemLabel="products"
            onPageChange={setPage}
          />
        </div>
        </div>
      )}

      <ProductFormDialog
        open={productModalOpen}
        onOpenChange={setProductModalOpen}
        product={editingProduct}
        categories={categories}
        existingProducts={products}
        photoUrl={
          editingProduct
            ? (editingProduct.photo_url ??
              productPhotos[editingProduct.product_id] ??
              null)
            : null
        }
        onSave={async (input, photoAction) => {
          const id = await saveProduct(input)
          if (photoAction.type === 'upload') {
            await uploadProductPhoto(id, photoAction.file)
          } else if (photoAction.type === 'remove') {
            await deleteProductPhoto(id)
          }
          toast.success(
            input.product_id
              ? `Saved product ${input.product_name}.`
              : `Created product ${input.product_name}.`,
          )
        }}
      />

      <VariantFormDialog
        open={variantModalOpen}
        onOpenChange={setVariantModalOpen}
        parentProduct={variantParentProduct}
        products={products}
        variant={editingVariant}
        onSave={async (input, photoAction) => {
          const id = await saveVariant(input)
          if (photoAction.type === 'upload') {
            await uploadVariantPhoto(id, photoAction.file)
          } else if (photoAction.type === 'remove') {
            await deleteVariantPhoto(id)
          }
          toast.success(
            input.variant_id
              ? `Updated variant ${input.variant_name} (${input.sku}).`
              : `Added variant ${input.variant_name} (${input.sku}).`,
          )
        }}
      />

      <Dialog
        open={Boolean(confirmToggle)}
        onOpenChange={(open) => !open && setConfirmToggle(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirmToggle?.nextActive
                ? 'Activate product variant?'
                : 'Archive / Deactivate product variant?'}
            </DialogTitle>
            <DialogDescription>
              {confirmToggle?.nextActive ? (
                <>
                  Make{' '}
                  <span className="font-semibold text-foreground">
                    {confirmToggle.variant.product_name} (
                    {confirmToggle.variant.variant_name})
                  </span>{' '}
                  available again at the sales counter.
                </>
              ) : (
                <>
                  Deactivating{' '}
                  <span className="font-semibold text-foreground">
                    {confirmToggle?.variant.product_name} (
                    {confirmToggle?.variant.variant_name})
                  </span>{' '}
                  hides it from Record New Sale while preserving all past receipts
                  and inventory movement history in MySQL.
                </>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={toggleBusy}
              onClick={() => setConfirmToggle(null)}
            >
              Cancel
            </Button>
            <Button
              variant={confirmToggle?.nextActive ? 'default' : 'destructive'}
              disabled={toggleBusy}
              onClick={handleConfirmToggle}
            >
              {toggleBusy ? <Loader2 className="animate-spin" /> : null}
              {confirmToggle?.nextActive
                ? 'Activate variant'
                : 'Deactivate variant'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

type PhotoAction =
  | { type: 'none' }
  | { type: 'upload'; file: File }
  | { type: 'remove' }

function ProductFormDialog({
  open,
  onOpenChange,
  product,
  categories,
  existingProducts,
  photoUrl,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  product: DbProduct | null
  categories: Array<{ category_id: number; category_name: string }>
  existingProducts: DbProduct[]
  photoUrl: string | null
  onSave: (
    input: {
      product_id?: number | null
      product_code: string
      product_name: string
      category_id: number
      description?: string | null
      expected_version?: string
    },
    photoAction: PhotoAction,
  ) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-[640px] sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {product ? 'Edit Product' : 'Add New Product'}
          </DialogTitle>
          <DialogDescription>
            Saved directly to the MySQL <code>product</code> table. Add one or
            more SKU variants after creating the product.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ProductFormBody
            key={product?.product_id ?? 'new'}
            product={product}
            categories={categories}
            existingProducts={existingProducts}
            photoUrl={photoUrl}
            onOpenChange={onOpenChange}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ProductFormBody({
  product,
  categories,
  existingProducts,
  photoUrl,
  onOpenChange,
  onSave,
}: {
  product: DbProduct | null
  categories: Array<{ category_id: number; category_name: string }>
  existingProducts: DbProduct[]
  photoUrl: string | null
  onOpenChange: (open: boolean) => void
  onSave: (
    input: {
      product_id?: number | null
      product_code: string
      product_name: string
      category_id: number
      description?: string | null
      expected_version?: string
    },
    photoAction: PhotoAction,
  ) => Promise<void>
}) {
  const [code, setCode] = useState(
    () =>
      product?.product_code ??
      `P${String(existingProducts.length + 2).padStart(3, '0')}`,
  )
  const [name, setName] = useState(product?.product_name ?? '')
  const [categoryId, setCategoryId] = useState<string>(
    () => String(product?.category_id ?? categories[0]?.category_id ?? 1),
  )
  const [description, setDescription] = useState(product?.description ?? '')
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(
    product ? photoUrl : null,
  )
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)

  const handlePhotoSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      setError('Only JPG, PNG, and WebP images are supported.')
      event.target.value = ''
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Please choose an image smaller than 2 MB.')
      event.target.value = ''
      return
    }
    setError(null)
    setSelectedFile(file)
    setRemoveExistingPhoto(false)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewPhoto(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError(null)
    if (!code.trim() || !name.trim()) {
      setError('Product code and product name are required.')
      return
    }
    const photoAction: PhotoAction = selectedFile
      ? { type: 'upload', file: selectedFile }
      : removeExistingPhoto
        ? { type: 'remove' }
        : { type: 'none' }

    submittingRef.current = true
    setSaving(true)
    try {
      await onSave(
        {
          product_id: product?.product_id ?? null,
          product_code: code.trim().toUpperCase(),
          product_name: name.trim(),
          category_id: Number(categoryId),
          description: description.trim() || null,
          expected_version: product?.version_token,
        },
        photoAction,
      )
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="min-w-0 space-y-4" noValidate>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <div className="min-w-0 space-y-1.5 sm:col-span-4">
          <Label htmlFor="prod-code">Product code *</Label>
          <Input
            id="prod-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            maxLength={15}
            required
            placeholder="P033"
            className="w-full font-mono"
          />
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-8">
          <Label htmlFor="prod-name">Product name *</Label>
          <Input
            id="prod-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={100}
            required
            placeholder="e.g. Cashew Pastillas"
            className="w-full"
          />
        </div>
      </div>

      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="prod-category">Category *</Label>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger id="prod-category" className="h-10.5 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((cat) => (
              <SelectItem
                key={cat.category_id}
                value={String(cat.category_id)}
              >
                {cat.category_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="prod-desc">Description (optional)</Label>
        <Textarea
          id="prod-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={255}
          rows={2}
          placeholder="Packaging notes or product details"
          className="w-full"
        />
      </div>

      <div className="min-w-0 space-y-3 rounded-xl border bg-muted/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <ProductSwatch
              name={name || 'Product'}
              categoryId={Number(categoryId)}
              productId={product?.product_id ?? 1}
              photoUrl={previewPhoto}
              className="h-14 w-14 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[14px] font-semibold">Product photo</p>
              <p className="truncate text-[12.5px] text-muted-foreground">
                {selectedFile
                  ? `Ready to upload: ${selectedFile.name}`
                  : previewPhoto
                    ? 'Current product photo saved on server'
                    : 'JPG, PNG, or WebP up to 2 MB'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Label
              htmlFor="prod-photo-upload"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3.5 text-[13px] font-medium shadow-2xs transition-colors hover:bg-accent"
            >
              <ImagePlus className="h-4 w-4" />
              {previewPhoto ? 'Replace photo' : 'Upload photo'}
            </Label>
            <input
              id="prod-photo-upload"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={handlePhotoSelect}
            />
            {previewPhoto ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Remove photo"
                onClick={() => {
                  setPreviewPhoto(null)
                  setSelectedFile(null)
                  setRemoveExistingPhoto(Boolean(product && photoUrl))
                }}
              >
                <Trash2 className="h-4 w-4 text-destructive" /> Remove
              </Button>
            ) : null}
          </div>
        </div>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          <Info className="mr-1.5 inline h-3.5 w-3.5 -translate-y-0.5 text-gold-deep" />
          Uploaded images are validated on the PHP server and stored as files in{' '}
          <span className="font-mono text-[11.5px] text-foreground">
            uploads/products/
          </span>
          , while only the photo URL is saved in MySQL{' '}
          <span className="font-mono text-[11.5px] text-foreground">
            product.photo_url
          </span>
          .
        </p>
      </div>

      {error ? (
        <p className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-[13.5px] font-medium text-destructive">
          {error}
        </p>
      ) : null}

      <DialogFooter className="pt-2">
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
          {product ? 'Save product' : 'Create product'}
        </Button>
      </DialogFooter>
    </form>
  )
}

function VariantFormDialog({
  open,
  onOpenChange,
  parentProduct,
  products,
  variant,
  onSave,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  parentProduct: DbProduct | null
  products: DbProduct[]
  variant: DbProductVariant | null
  onSave: (
    input: {
      variant_id?: number | null
      product_id: number
      sku: string
      variant_name: string
      price: number | null
      is_active: boolean
      expected_version?: string
    },
    photoAction: PhotoAction,
  ) => Promise<void>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-[640px] sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle>
            {variant ? 'Edit Product Variant (SKU)' : 'Add Product Variant (SKU)'}
          </DialogTitle>
          <DialogDescription>
            Each variant holds its own unique SKU, flavor/pack size, selling
            price, and optional variant-specific photo in MySQL{' '}
            <code>product_variant</code>.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <VariantFormBody
            key={`${variant?.variant_id ?? 'new'}-${parentProduct?.product_id ?? 'none'}`}
            parentProduct={parentProduct}
            products={products}
            variant={variant}
            onOpenChange={onOpenChange}
            onSave={onSave}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function VariantFormBody({
  parentProduct,
  products,
  variant,
  onOpenChange,
  onSave,
}: {
  parentProduct: DbProduct | null
  products: DbProduct[]
  variant: DbProductVariant | null
  onOpenChange: (open: boolean) => void
  onSave: (
    input: {
      variant_id?: number | null
      product_id: number
      sku: string
      variant_name: string
      price: number | null
      is_active: boolean
      expected_version?: string
    },
    photoAction: PhotoAction,
  ) => Promise<void>
}) {
  const targetProd = parentProduct ?? products[0]
  const defaultCodeNum = targetProd?.product_code.replace(/\D/g, '') || '001'
  const [productId, setProductId] = useState<string>(
    () => String(variant?.product_id ?? targetProd?.product_id ?? 1),
  )
  const [sku, setSku] = useState(
    () => variant?.sku ?? `SS-${defaultCodeNum}-01`,
  )
  const [variantName, setVariantName] = useState(
    variant?.variant_name ?? 'Standard',
  )
  const [price, setPrice] = useState(
    variant && variant.price !== null ? String(variant.price) : '',
  )
  const [isActive, setIsActive] = useState(variant?.is_active ?? true)
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(
    variant?.photo_url ?? null,
  )
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submittingRef = useRef(false)

  const currentParent =
    products.find((p) => String(p.product_id) === productId) ?? targetProd

  const handlePhotoSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      setError('Only JPG, PNG, and WebP images are supported.')
      event.target.value = ''
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Please choose an image smaller than 2 MB.')
      event.target.value = ''
      return
    }
    setError(null)
    setSelectedFile(file)
    setRemoveExistingPhoto(false)
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewPhoto(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submittingRef.current) return
    setError(null)
    if (!sku.trim() || !variantName.trim()) {
      setError('SKU and variant name are required.')
      return
    }
    const parsedPrice = price.trim() === '' ? null : Number(price)
    if (parsedPrice !== null && (Number.isNaN(parsedPrice) || parsedPrice <= 0)) {
      setError('Selling price must be a positive amount.')
      return
    }
    if (isActive && parsedPrice === null) {
      setError('Active variants must have a selling price.')
      return
    }

    const photoAction: PhotoAction = selectedFile
      ? { type: 'upload', file: selectedFile }
      : removeExistingPhoto
        ? { type: 'remove' }
        : { type: 'none' }

    submittingRef.current = true
    setSaving(true)
    try {
      await onSave(
        {
          variant_id: variant?.variant_id ?? null,
          product_id: Number(productId),
          sku: sku.trim().toUpperCase(),
          variant_name: variantName.trim(),
          price: parsedPrice,
          is_active: isActive,
          expected_version: variant?.version_token,
        },
        photoAction,
      )
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save variant.')
    } finally {
      submittingRef.current = false
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="min-w-0 space-y-4" noValidate>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="var-product">Parent product *</Label>
        <Select value={productId} onValueChange={setProductId}>
          <SelectTrigger id="var-product" className="h-10.5 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {products.map((p) => (
              <SelectItem key={p.product_id} value={String(p.product_id)}>
                {p.product_code} · {p.product_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        <div className="min-w-0 space-y-1.5 sm:col-span-4">
          <Label htmlFor="var-sku">SKU *</Label>
          <Input
            id="var-sku"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            maxLength={20}
            required
            placeholder="SS-002-01"
            className="w-full font-mono"
          />
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-8">
          <Label htmlFor="var-name">Variant / Flavor &amp; Pack size *</Label>
          <Input
            id="var-name"
            value={variantName}
            onChange={(e) => setVariantName(e.target.value)}
            maxLength={100}
            required
            placeholder="e.g. Salted Caramel | Box of 25"
            className="w-full"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="var-price">Selling price (₱) *</Label>
          <Input
            id="var-price"
            inputMode="decimal"
            value={price}
            onChange={(e) =>
              setPrice(e.target.value.replace(/[^\d.]/g, ''))
            }
            placeholder="260.00"
            className="tabular w-full"
          />
        </div>
        <div className="flex min-w-0 flex-col justify-end">
          <label className="flex h-10.5 items-center justify-between rounded-lg border bg-muted/40 px-3.5 text-[14px] font-medium">
            <span>Active for counter sale</span>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </label>
        </div>
      </div>

      <div className="min-w-0 space-y-3 rounded-xl border bg-muted/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <ProductSwatch
              name={variantName || 'Variant'}
              categoryId={currentParent?.category_id ?? 1}
              productId={variant?.variant_id ?? 1}
              photoUrl={previewPhoto ?? currentParent?.photo_url ?? null}
              className="h-14 w-14 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[14px] font-semibold">
                Variant / SKU photo{' '}
                <span className="font-normal text-muted-foreground">
                  ({sku || 'SKU'})
                </span>
              </p>
              <p className="truncate text-[12.5px] text-muted-foreground">
                {selectedFile
                  ? `Ready to upload: ${selectedFile.name}`
                  : previewPhoto
                    ? 'Custom photo saved for this variant'
                    : currentParent?.photo_url
                      ? 'Using main product photo as fallback'
                      : 'JPG, PNG, or WebP up to 2 MB'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Label
              htmlFor="var-photo-upload"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3.5 text-[13px] font-medium shadow-2xs transition-colors hover:bg-accent"
            >
              <ImagePlus className="h-4 w-4" />
              {previewPhoto ? 'Replace photo' : 'Upload photo'}
            </Label>
            <input
              id="var-photo-upload"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={handlePhotoSelect}
            />
            {previewPhoto ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Remove variant photo"
                onClick={() => {
                  setPreviewPhoto(null)
                  setSelectedFile(null)
                  setRemoveExistingPhoto(Boolean(variant?.photo_url))
                }}
              >
                <Trash2 className="h-4 w-4 text-destructive" /> Remove
              </Button>
            ) : null}
          </div>
        </div>
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          <Info className="mr-1.5 inline h-3.5 w-3.5 -translate-y-0.5 text-gold-deep" />
          Each flavor/variant has its own photo stored in{' '}
          <span className="font-mono text-[11.5px] text-foreground">
            uploads/products/
          </span>{' '}
          and saved in MySQL{' '}
          <span className="font-mono text-[11.5px] text-foreground">
            product_variant.photo_url
          </span>
          . If left empty, the main product photo is used as a fallback.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg bg-destructive/10 px-3.5 py-2.5 text-[13.5px] font-medium text-destructive">
          {error}
        </p>
      ) : null}

      <DialogFooter className="pt-2">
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
          {variant ? 'Save variant' : 'Create variant'}
        </Button>
      </DialogFooter>
    </form>
  )
}
