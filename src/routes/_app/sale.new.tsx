import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  Banknote,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Loader2,
  Minus,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  PageHeader,
  ProductSwatch,
  StockPill,
} from '@/components/sweetsync/parts'
import { ReceiptDialog } from '@/components/sweetsync/receipt'
import type { XenditPreferredMethod } from '@/lib/api'
import type {
  DbPaymentMethod,
  DbSale,
  DbSaleStatus,
  XenditSessionStatus,
} from '@/lib/fixtures'
import { formatPeso } from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/sale/new')({
  head: () => ({ meta: [{ title: 'Record New Sale · SweetSync' }] }),
  component: NewSalePage,
})

type XenditBannerState = {
  kind: XenditSessionStatus | 'ERROR'
  returnedStatus: string
  saleId: number | null
  receiptNo: string
  referenceId: string
  amount: number | null
  channel: string | null
  paymentLinkUrl: string | null
  failureReason: string | null
  sale: DbSale | null
}

const PAYMENT_OPTIONS: {
  value: DbPaymentMethod
  label: string
  icon: typeof Banknote
}[] = [
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'gcash', label: 'GCash', icon: Smartphone },
  { value: 'bank_transfer', label: 'Bank Transfer', icon: Building2 },
  { value: 'card', label: 'Card', icon: CreditCard },
]

const XENDIT_METHOD_INFO: Record<
  XenditPreferredMethod,
  { title: string; buttonLabel: string; description: string }
> = {
  gcash: {
    title: 'Xendit Hosted Checkout · GCash',
    buttonLabel: 'Pay with GCash via Xendit (Test Mode)',
    description:
      'Opens Xendit Hosted Checkout with GCash selected (if enabled on your Test Mode account; otherwise shows available Xendit channels). Sale stays Pending and inventory is not deducted until Xendit confirms payment.',
  },
  bank_transfer: {
    title: 'Xendit Hosted Checkout · Bank Transfer',
    buttonLabel: 'Pay via Bank Transfer on Xendit (Test Mode)',
    description:
      'Opens Xendit Hosted Checkout with available PH bank transfer / QRPH options (or all enabled Test Mode channels if bank pre-filtering is unavailable). Sale stays Pending and inventory is not deducted until Xendit confirms payment.',
  },
  card: {
    title: 'Xendit Hosted Checkout · Card',
    buttonLabel: 'Pay with Card via Xendit (Test Mode)',
    description:
      'Opens Xendit Hosted Checkout with Credit/Debit Card selected (if enabled on your Test Mode account). Sale stays Pending and inventory is not deducted until Xendit confirms payment.',
  },
}

function isXenditMethod(
  method: DbPaymentMethod,
): method is XenditPreferredMethod {
  return method === 'gcash' || method === 'bank_transfer' || method === 'card'
}

function makeSaleRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function NewSalePage() {
  const {
    ready,
    backendConnected,
    xenditEnabled,
    xenditKeyConfigured,
    xenditTableReady,
    categories,
    variants,
    user,
    settings,
    productPhotos,
    getVariantThreshold,
    recordSale,
    startXenditCheckout,
    verifyXenditCheckout,
  } = useSweetSync()

  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState<number | 'all'>('all')
  const [cart, setCart] = useState<Record<number, number>>({})
  const [paymentMethod, setPaymentMethod] = useState<DbPaymentMethod>('cash')
  const [manualFallback, setManualFallback] = useState(false)
  const [saleStatus, setSaleStatus] =
    useState<Exclude<DbSaleStatus, 'voided'>>('completed')
  const [discountInput, setDiscountInput] = useState('')
  const [cashReceived, setCashReceived] = useState('')
  const [referenceNo, setReferenceNo] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [override, setOverride] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [verifyingXendit, setVerifyingXendit] = useState(false)
  const [retryingXendit, setRetryingXendit] = useState(false)
  const [xenditBanner, setXenditBanner] = useState<XenditBannerState | null>(
    null,
  )
  const [receipt, setReceipt] = useState<DbSale | null>(null)
  const submittingRef = useRef(false)
  const requestIdRef = useRef<string>(makeSaleRequestId())
  const handledReturnRef = useRef<string | null>(null)

  const isOwner = user?.role === 'owner'
  const onlineMethod = isXenditMethod(paymentMethod) ? paymentMethod : null
  const useXenditFlow = onlineMethod !== null && !manualFallback

  useEffect(() => {
    if (!ready || !user || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const statusParam = params.get('xendit_status')
    const saleIdRaw = params.get('sale_id')
    const saleIdNum = saleIdRaw ? Number(saleIdRaw) : 0
    const refParam = params.get('ref')?.trim() ?? ''
    if (!statusParam || (!saleIdNum && !refParam)) return

    const key = `${statusParam}:${saleIdNum}:${refParam}`
    if (handledReturnRef.current === key) return
    handledReturnRef.current = key

    window.history.replaceState({}, '', '/sale/new')

    let active = true
    verifyXenditCheckout({
      sale_id: Number.isFinite(saleIdNum) && saleIdNum > 0 ? saleIdNum : undefined,
      reference_id: refParam || undefined,
    })
      .then((res) => {
        if (!active) return
        setXenditBanner({
          kind: res.session.session_status,
          returnedStatus: statusParam,
          saleId: res.sale_id,
          receiptNo: res.sale?.receipt_no ?? `#${res.sale_id}`,
          referenceId: res.session.reference_id,
          amount: res.session.amount,
          channel: res.session.payment_channel,
          paymentLinkUrl: res.session.payment_link_url,
          failureReason: res.session.failure_reason,
          sale: res.sale,
        })
        if (res.session.session_status === 'COMPLETED' && res.sale) {
          setReceipt(res.sale)
          toast.success(`Xendit payment confirmed · ${res.sale.receipt_no}`, {
            description:
              'Payment verified, inventory deducted, and receipt saved to MySQL.',
          })
        } else if (res.session.session_status === 'EXPIRED') {
          toast.warning('Xendit checkout session expired before payment.')
        } else if (
          res.session.session_status === 'FAILED' ||
          res.session.session_status === 'CANCELED' ||
          statusParam === 'cancelled'
        ) {
          toast.info(
            'Xendit checkout was not completed. You can retry without duplicating the order.',
          )
        }
      })
      .catch((err: unknown) => {
        if (!active) return
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to verify Xendit payment status.'
        setXenditBanner({
          kind: 'ERROR',
          returnedStatus: statusParam,
          saleId:
            Number.isFinite(saleIdNum) && saleIdNum > 0 ? saleIdNum : null,
          receiptNo: saleIdNum > 0 ? `#${saleIdNum}` : '',
          referenceId: refParam,
          amount: null,
          channel: null,
          paymentLinkUrl: null,
          failureReason: msg,
          sale: null,
        })
        toast.error(msg)
      })

    return () => {
      active = false
    }
  }, [ready, user, verifyXenditCheckout])

  const visibleVariants = useMemo(() => {
    const q = query.trim().toLowerCase()
    return variants.filter((v) => {
      if (!v.is_active || v.price === null) return false
      if (!settings.showOutOfStockInPos && v.stock_qty <= 0 && !override)
        return false
      if (categoryId !== 'all' && v.category_id !== categoryId) return false
      if (!q) return true
      return (
        v.product_name.toLowerCase().includes(q) ||
        v.variant_name.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        v.product_code.toLowerCase().includes(q)
      )
    })
  }, [
    variants,
    query,
    categoryId,
    settings.showOutOfStockInPos,
    override,
  ])

  const lines = useMemo(
    () =>
      Object.entries(cart)
        .map(([idStr, qty]) => {
          const variant = variants.find((v) => v.variant_id === Number(idStr))
          return variant && variant.price !== null
            ? { variant, qty, unitPrice: variant.price }
            : null
        })
        .filter((l) => l !== null),
    [cart, variants],
  )

  const subtotal = lines.reduce(
    (sum, line) => sum + line.unitPrice * line.qty,
    0,
  )
  const discount = Math.min(
    subtotal,
    Math.max(0, Number(discountInput) || 0),
  )
  const totalDue = Math.max(0, subtotal - discount)
  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0)
  const cash = Number(cashReceived)
  const change =
    cashReceived && cash >= totalDue ? cash - totalDue : null

  const setQuantity = (variantId: number, qty: number) => {
    const variant = variants.find((v) => v.variant_id === variantId)
    if (!variant) return
    const limit = override && isOwner ? Infinity : variant.stock_qty
    if (qty > limit) {
      toast.warning(
        `Only ${variant.stock_qty} unit(s) of ${variant.product_name} (${variant.variant_name}) on hand.`,
      )
      return
    }
    setCart((current) => {
      const next = { ...current }
      if (qty <= 0) delete next[variantId]
      else next[variantId] = qty
      return next
    })
  }

  const resetOrder = () => {
    setCart({})
    setPaymentMethod('cash')
    setManualFallback(false)
    setSaleStatus('completed')
    setDiscountInput('')
    setCashReceived('')
    setReferenceNo('')
    setCustomerName('')
    setCustomerEmail('')
    requestIdRef.current = makeSaleRequestId()
  }

  const handleVerifyBanner = async () => {
    if (!xenditBanner || verifyingXendit) return
    setVerifyingXendit(true)
    try {
      const res = await verifyXenditCheckout({
        sale_id: xenditBanner.saleId ?? undefined,
        reference_id: xenditBanner.referenceId || undefined,
      })
      setXenditBanner({
        kind: res.session.session_status,
        returnedStatus: xenditBanner.returnedStatus,
        saleId: res.sale_id,
        receiptNo: res.sale?.receipt_no ?? xenditBanner.receiptNo,
        referenceId: res.session.reference_id,
        amount: res.session.amount,
        channel: res.session.payment_channel,
        paymentLinkUrl: res.session.payment_link_url,
        failureReason: res.session.failure_reason,
        sale: res.sale,
      })
      if (res.session.session_status === 'COMPLETED' && res.sale) {
        setReceipt(res.sale)
        toast.success(`Xendit payment confirmed · ${res.sale.receipt_no}`)
      } else if (res.session.session_status === 'ACTIVE') {
        toast.info('Payment is still pending confirmation on Xendit.')
      } else {
        toast.warning(`Xendit session status: ${res.session.session_status}`)
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to verify payment status.',
      )
    } finally {
      setVerifyingXendit(false)
    }
  }

  const handleRetryBanner = async () => {
    if (!xenditBanner?.saleId || retryingXendit) return
    setRetryingXendit(true)
    try {
      const res = await startXenditCheckout({
        retry_sale_id: xenditBanner.saleId,
        allow_override: override && isOwner,
        client_request_id: makeSaleRequestId(),
      })
      toast.success('Redirecting to Xendit Hosted Checkout (Test Mode)…')
      window.location.assign(res.payment_link_url)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Unable to restart Xendit checkout.',
      )
      setRetryingXendit(false)
    }
  }

  const submit = async () => {
    if (submittingRef.current) return
    if (!lines.length) {
      toast.error('Add at least one product variant to the order.')
      return
    }

    if (useXenditFlow && onlineMethod) {
      if (totalDue <= 0) {
        toast.error(
          'Xendit checkout requires a total amount greater than ₱0.00.',
        )
        return
      }
      submittingRef.current = true
      setSubmitting(true)
      try {
        const res = await startXenditCheckout({
          items: lines.map((line) => ({
            variant_id: line.variant.variant_id,
            qty: line.qty,
          })),
          discount,
          preferred_method: onlineMethod,
          reference_no: referenceNo.trim() || undefined,
          allow_override: override && isOwner,
          client_request_id: requestIdRef.current,
          customer_name: customerName.trim() || undefined,
          customer_email: customerEmail.trim() || undefined,
        })
        toast.success('Pending sale created · Opening Xendit Test Checkout…', {
          description: res.channel_fallback
            ? `${res.receipt_no ?? `#${res.sale_id}`} · Channel pre-filtering was unavailable on this account, so all enabled Xendit Test channels will be shown.`
            : `${res.receipt_no ?? `#${res.sale_id}`} · Inventory will deduct only after Xendit confirms payment.`,
        })
        window.location.assign(res.payment_link_url)
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Unable to start Xendit checkout.',
        )
        submittingRef.current = false
        setSubmitting(false)
      }
      return
    }

    if (
      saleStatus === 'completed' &&
      paymentMethod === 'cash' &&
      cashReceived &&
      cash < totalDue
    ) {
      toast.error('Cash received is less than the total due.')
      return
    }
    submittingRef.current = true
    setSubmitting(true)
    try {
      const created = await recordSale({
        items: lines.map((line) => ({
          variant_id: line.variant.variant_id,
          qty: line.qty,
          unit_price: line.unitPrice,
        })),
        payment_method: paymentMethod,
        sale_status: saleStatus,
        discount,
        cash_received:
          paymentMethod === 'cash' && cashReceived ? cash : undefined,
        reference_no: referenceNo.trim() || undefined,
        allow_override: override && isOwner,
        client_request_id: requestIdRef.current,
      })
      toast.success(`Sale recorded · ${created.receipt_no}`, {
        description:
          created.sale_status === 'completed'
            ? 'Inventory movements deducted and receipt saved to MySQL.'
            : 'Saved as draft transaction (stock not deducted until completed).',
      })
      setReceipt(created)
      resetOrder()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to record sale.')
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-content animate-fade-in-up">
      <PageHeader
        eyebrow="Sales Counter · Walk-in POS"
        title="Record New Sale"
        description="Select product variants to ring up a walk-in transaction. Inventory is deducted automatically when completed."
        actions={
          isOwner ? (
            <label className="flex items-center gap-2.5 rounded-full border bg-card px-4 py-2 text-[13.5px] font-medium">
              <Switch checked={override} onCheckedChange={setOverride} />
              Allow stock override (Owner)
            </label>
          ) : null
        }
      />

      {xenditBanner ? (
        <div
          role="status"
          className={cn(
            'mt-4 rounded-xl border p-4 shadow-xs sm:p-5',
            xenditBanner.kind === 'COMPLETED' &&
              'border-success/40 bg-success/10',
            xenditBanner.kind === 'ACTIVE' &&
              'border-gold/60 bg-accent/50',
            (xenditBanner.kind === 'EXPIRED' ||
              xenditBanner.kind === 'FAILED' ||
              xenditBanner.kind === 'CANCELED' ||
              xenditBanner.kind === 'ERROR') &&
              'border-destructive/40 bg-destructive/5',
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              {xenditBanner.kind === 'COMPLETED' ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              ) : xenditBanner.kind === 'ACTIVE' ? (
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-gold-deep" />
              ) : (
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              )}
              <div className="min-w-0">
                <p className="text-[14.5px] font-bold">
                  {xenditBanner.kind === 'COMPLETED'
                    ? `Xendit Test Payment Confirmed · ${xenditBanner.receiptNo}`
                    : xenditBanner.kind === 'ACTIVE' &&
                        xenditBanner.returnedStatus === 'cancelled'
                      ? `Xendit Checkout Cancelled · ${xenditBanner.receiptNo}`
                      : xenditBanner.kind === 'ACTIVE'
                        ? `Xendit Payment Pending · ${xenditBanner.receiptNo}`
                        : xenditBanner.kind === 'EXPIRED'
                          ? `Xendit Checkout Expired · ${xenditBanner.receiptNo}`
                          : `Xendit Payment Not Completed${xenditBanner.receiptNo ? ` · ${xenditBanner.receiptNo}` : ''}`}
                </p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {xenditBanner.kind === 'COMPLETED'
                    ? `Paid ${xenditBanner.amount !== null ? formatPeso(xenditBanner.amount) : ''}${xenditBanner.channel ? ` via ${xenditBanner.channel}` : ''}. Sale completed and inventory deducted in MySQL.`
                    : xenditBanner.kind === 'ACTIVE' &&
                        xenditBanner.returnedStatus === 'cancelled'
                      ? 'Customer returned before completing Xendit checkout. No inventory was deducted. Continue checkout, retry with Xendit, or settle manually in Sales History.'
                      : xenditBanner.kind === 'ACTIVE'
                        ? 'Awaiting confirmation from Xendit. No inventory has been deducted yet.'
                        : xenditBanner.failureReason ||
                          'Payment was not completed. No inventory was deducted; you can retry with Xendit without creating a duplicate sale.'}
                </p>
                {xenditBanner.referenceId ? (
                  <p className="mt-1 truncate font-mono text-[11.5px] text-muted-foreground">
                    Ref: {xenditBanner.referenceId}
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setXenditBanner(null)}
              aria-label="Dismiss payment status"
              className="self-end rounded-md p-1 text-muted-foreground hover:text-foreground sm:self-start"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {xenditBanner.kind === 'COMPLETED' && xenditBanner.sale ? (
              <Button
                type="button"
                size="sm"
                onClick={() => setReceipt(xenditBanner.sale)}
              >
                <ReceiptText /> View &amp; print receipt
              </Button>
            ) : null}
            {xenditBanner.kind === 'ACTIVE' && xenditBanner.paymentLinkUrl ? (
              <Button type="button" size="sm" asChild>
                <a href={xenditBanner.paymentLinkUrl}>
                  <ExternalLink /> Continue Xendit Checkout
                </a>
              </Button>
            ) : null}
            {xenditBanner.kind !== 'COMPLETED' && xenditBanner.saleId ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={verifyingXendit}
                  onClick={() => void handleVerifyBanner()}
                >
                  {verifyingXendit ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <RefreshCw />
                  )}
                  Check Payment Status
                </Button>
                {xenditEnabled ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      xenditBanner.kind === 'ACTIVE' ? 'outline' : 'default'
                    }
                    disabled={retryingXendit}
                    onClick={() => void handleRetryBanner()}
                  >
                    {retryingXendit ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <ExternalLink />
                    )}
                    Retry with Xendit
                  </Button>
                ) : null}
              </>
            ) : null}
            <Button type="button" size="sm" variant="ghost" asChild>
              <Link to="/sales">Open Sales History</Link>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-5 grid gap-5 sm:mt-6 sm:gap-6 lg:grid-cols-[1fr_420px]">
        <section aria-label="Product Variants" className="min-w-0">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:gap-3">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search product, variant, or SKU…"
                aria-label="Search products"
                className="w-full pl-10"
              />
            </div>
            <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setCategoryId('all')}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors sm:px-3.5 sm:py-2 sm:text-[13.5px]',
                  categoryId === 'all'
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                All
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.category_id}
                  type="button"
                  onClick={() => setCategoryId(cat.category_id)}
                  className={cn(
                    'shrink-0 rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors sm:px-3.5 sm:py-2 sm:text-[13.5px]',
                    categoryId === cat.category_id
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {cat.category_name}
                </button>
              ))}
            </div>
          </div>

          {visibleVariants.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed bg-card p-10 text-center sm:p-12">
              <p className="text-[15.5px] font-semibold">
                No product variants match that search.
              </p>
              <p className="mt-1 text-[13.5px] text-muted-foreground">
                Try another search term or restock items in Inventory.
              </p>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3.5 xl:grid-cols-4">
              {visibleVariants.map((variant) => {
                const inCart = cart[variant.variant_id] ?? 0
                const soldOut =
                  variant.stock_qty <= 0 && !(override && isOwner)
                const threshold = getVariantThreshold(variant.variant_id)
                return (
                  <button
                    key={variant.variant_id}
                    type="button"
                    disabled={soldOut}
                    onClick={() => setQuantity(variant.variant_id, inCart + 1)}
                    className={cn(
                      'group relative flex min-w-0 flex-col rounded-xl border bg-card p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring motion-reduce:transition-none sm:p-4',
                      inCart && 'border-primary ring-2 ring-primary/40',
                      soldOut &&
                        'cursor-not-allowed opacity-60 hover:translate-y-0 hover:shadow-none',
                    )}
                  >
                    {inCart ? (
                      <span className="absolute right-2 top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-[12px] font-bold text-primary-foreground shadow sm:right-2.5 sm:top-2.5 sm:h-7 sm:min-w-7 sm:px-2 sm:text-[12.5px]">
                        {inCart}
                      </span>
                    ) : null}
                    <ProductSwatch
                      name={variant.variant_name}
                      categoryId={variant.category_id}
                      productId={variant.variant_id}
                      photoUrl={
                        variant.photo_url ??
                        productPhotos[variant.product_id] ??
                        null
                      }
                      className="h-16 w-full rounded-lg text-[18px] sm:h-20 sm:text-[20px]"
                    />
                    <p className="mt-2.5 line-clamp-1 text-[14px] font-bold leading-snug sm:mt-3 sm:text-[15px]">
                      {variant.product_name}
                    </p>
                    <p className="mt-0.5 line-clamp-1 text-[12px] font-medium text-muted-foreground sm:text-[13px]">
                      {variant.variant_name}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/80 sm:text-[11.5px]">
                      {variant.sku}
                    </p>
                    <div className="mt-auto flex items-end justify-between gap-2 pt-2.5 sm:pt-3">
                      <p className="tabular text-[15px] font-bold text-primary-deep sm:text-[16px]">
                        {formatPeso(variant.price ?? 0)}
                      </p>
                    </div>
                    <div className="mt-1.5 max-w-full overflow-hidden sm:mt-2">
                      <StockPill
                        stockQty={variant.stock_qty}
                        threshold={threshold}
                        movementCount={variant.movement_count}
                      />
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        <aside
          aria-label="Current order"
          className="h-fit min-w-0 rounded-xl border bg-card shadow-xs lg:sticky lg:top-22"
        >
          <div className="flex items-center justify-between border-b px-4 py-3.5 sm:px-5 sm:py-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShoppingBag className="h-5 w-5 shrink-0 text-primary" />
              <div className="min-w-0">
                <h2 className="text-[15.5px] font-bold sm:text-[16px]">
                  Walk-in Order
                </h2>
                <p className="truncate text-[12px] text-muted-foreground">
                  Cashier: {user?.name}
                </p>
              </div>
            </div>
            {lines.length ? (
              <button
                type="button"
                onClick={() => setCart({})}
                className="shrink-0 text-[13px] font-semibold text-muted-foreground hover:text-destructive"
              >
                Clear order
              </button>
            ) : null}
          </div>

          <div className="space-y-4 p-4 sm:p-5">
            {lines.length === 0 ? (
              <div className="rounded-xl border border-dashed px-4 py-8 text-center sm:py-10">
                <p className="text-[14.5px] font-semibold">Order is empty</p>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  Tap any product variant above to add it to this receipt.
                </p>
              </div>
            ) : (
              <ul className="divide-y rounded-xl border">
                {lines.map(({ variant, qty, unitPrice }) => (
                  <li
                    key={variant.variant_id}
                    className="flex flex-wrap items-center gap-2.5 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:px-3.5 sm:py-3"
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
                      className="h-9 w-9 shrink-0 rounded-lg text-[12px] sm:h-10 sm:w-10"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold sm:text-[14px]">
                        {variant.product_name}
                      </p>
                      <p className="truncate text-[12px] text-muted-foreground sm:text-[12.5px]">
                        {variant.variant_name} · {formatPeso(unitPrice)}
                      </p>
                    </div>
                    <div className="ml-auto flex items-center gap-2 sm:ml-0 sm:gap-3">
                      <div className="flex items-center rounded-lg border">
                        <button
                          type="button"
                          aria-label={`Remove one ${variant.product_name}`}
                          onClick={() =>
                            setQuantity(variant.variant_id, qty - 1)
                          }
                          className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-foreground"
                        >
                          {qty === 1 ? (
                            <Trash2 className="h-4 w-4 text-destructive" />
                          ) : (
                            <Minus className="h-4 w-4" />
                          )}
                        </button>
                        <span className="tabular w-7 text-center text-[13.5px] font-bold sm:w-8 sm:text-[14px]">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add one ${variant.product_name}`}
                          onClick={() =>
                            setQuantity(variant.variant_id, qty + 1)
                          }
                          className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-foreground"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="tabular min-w-[68px] text-right text-[13.5px] font-bold sm:w-[82px] sm:text-[14px]">
                        {formatPeso(unitPrice * qty)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div
              className={cn(
                'grid grid-cols-1 gap-3',
                !useXenditFlow && 'sm:grid-cols-2',
              )}
            >
              <div className="space-y-1.5">
                <Label htmlFor="discount" className="text-[13px] font-semibold">
                  Discount (₱)
                </Label>
                <Input
                  id="discount"
                  inputMode="decimal"
                  value={discountInput}
                  onChange={(e) =>
                    setDiscountInput(e.target.value.replace(/[^\d.]/g, ''))
                  }
                  placeholder="0.00"
                  className="tabular h-10"
                />
              </div>
              {!useXenditFlow ? (
                <div className="space-y-1.5">
                  <Label className="text-[13px] font-semibold">
                    Transaction status
                  </Label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                    {(['completed', 'draft'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSaleStatus(st)}
                        className={cn(
                          'rounded-md py-1.5 text-[12.5px] font-semibold transition-colors',
                          saleStatus === st
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground',
                        )}
                      >
                        {st === 'completed' ? 'Completed' : 'Draft'}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label className="text-[13px] font-semibold">
                Payment method
              </Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PAYMENT_OPTIONS.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={paymentMethod === value}
                    onClick={() => {
                      setPaymentMethod(value)
                      if (value === 'cash') setManualFallback(false)
                    }}
                    className={cn(
                      'flex flex-col items-center gap-1 rounded-xl border px-2.5 py-2.5 text-[12px] font-semibold transition-colors',
                      paymentMethod === value
                        ? 'border-primary bg-primary-soft text-primary-deep'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-4.5 w-4.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {onlineMethod ? (
              <div className="space-y-3 rounded-xl border border-primary/30 bg-primary-soft/40 p-3.5 text-[12.5px]">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <p className="font-semibold text-primary-deep">
                        {XENDIT_METHOD_INFO[onlineMethod].title}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {manualFallback
                          ? 'Manual fallback active — bypasses Xendit Hosted Checkout and records a manual counter payment reference.'
                          : XENDIT_METHOD_INFO[onlineMethod].description}
                      </p>
                    </div>
                  </div>
                  {!manualFallback ? (
                    <span className="shrink-0 rounded-full border border-gold/60 bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold-deep">
                      Test Mode
                    </span>
                  ) : null}
                </div>

                {!manualFallback && backendConnected && !xenditEnabled ? (
                  <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[12px] text-destructive">
                    {!xenditTableReady
                      ? 'Database migration 003_xendit_payment_sessions.sql has not been applied yet.'
                      : !xenditKeyConfigured
                        ? 'Railway PHP backend is missing XENDIT_SECRET_KEY (Test Mode xnd_development_...).'
                        : 'Xendit Test Mode is not configured on the server.'}{' '}
                    Enable manual reference fallback below if you need to record
                    this payment manually.
                  </div>
                ) : null}

                {!manualFallback ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label
                        htmlFor="xendit-name"
                        className="text-[12px] font-semibold"
                      >
                        Customer name{' '}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        id="xendit-name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Walk-in Customer"
                        maxLength={100}
                        className="h-9 bg-card text-[13px]"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label
                        htmlFor="xendit-email"
                        className="text-[12px] font-semibold"
                      >
                        Customer email{' '}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        id="xendit-email"
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="walkin@ayingspastillas.ph"
                        maxLength={120}
                        className="h-9 bg-card text-[13px]"
                      />
                    </div>
                  </div>
                ) : null}

                <label className="flex items-center justify-between gap-3 border-t border-primary/15 pt-2.5 text-[12px] font-medium text-muted-foreground">
                  <span>Use manual reference fallback instead of Xendit</span>
                  <Switch
                    checked={manualFallback}
                    onCheckedChange={setManualFallback}
                  />
                </label>
              </div>
            ) : null}

            {paymentMethod === 'cash' && saleStatus === 'completed' ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="cash" className="text-[13px] font-semibold">
                    Cash received (₱)
                  </Label>
                  <Input
                    id="cash"
                    inputMode="decimal"
                    value={cashReceived}
                    onChange={(event) =>
                      setCashReceived(
                        event.target.value.replace(/[^\d.]/g, ''),
                      )
                    }
                    placeholder="0.00"
                    className="tabular h-10"
                  />
                </div>
                <div className="space-y-1.5">
                  <p className="text-[13px] font-semibold">Change due</p>
                  <p
                    className={cn(
                      'tabular flex h-10 items-center rounded-lg bg-muted px-3.5 text-[14.5px] font-bold',
                      cashReceived && cash < totalDue && 'text-destructive',
                    )}
                  >
                    {change !== null
                      ? formatPeso(change)
                      : cashReceived && cash < totalDue
                        ? 'Short'
                        : '—'}
                  </p>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="ref-note" className="text-[13px] font-semibold">
                {useXenditFlow ? 'Order note' : 'Payment reference / Note'}{' '}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Textarea
                id="ref-note"
                value={referenceNo}
                onChange={(event) => setReferenceNo(event.target.value)}
                placeholder={
                  useXenditFlow
                    ? 'e.g. Pasalubong gift box order'
                    : 'e.g. GCash Ref #9012384 or Pasalubong box order'
                }
                maxLength={100}
                rows={2}
              />
            </div>
          </div>

          <div className="space-y-3 border-t bg-muted/40 px-5 py-4">
            <div className="flex items-center justify-between text-[13.5px] text-muted-foreground">
              <span>Subtotal · {itemCount} unit(s)</span>
              <span className="tabular font-medium">
                {formatPeso(subtotal)}
              </span>
            </div>
            {discount > 0 ? (
              <div className="flex items-center justify-between text-[13.5px] text-success">
                <span>Discount</span>
                <span className="tabular font-medium">
                  -{formatPeso(discount)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-[16px] font-bold">Total Due</span>
              <span className="tabular text-[26px] font-bold text-primary-deep">
                {formatPeso(totalDue)}
              </span>
            </div>
            <Button
              type="button"
              size="lg"
              onClick={submit}
              disabled={
                !lines.length ||
                submitting ||
                (useXenditFlow &&
                  (totalDue <= 0 || (backendConnected && !xenditEnabled)))
              }
              className="h-12 w-full text-[15px] font-semibold"
            >
              {submitting ? (
                <Loader2 className="animate-spin" />
              ) : useXenditFlow ? (
                <ExternalLink />
              ) : (
                <Check />
              )}
              {useXenditFlow && onlineMethod
                ? XENDIT_METHOD_INFO[onlineMethod].buttonLabel
                : saleStatus === 'completed'
                  ? 'Complete & Record Sale'
                  : 'Save Draft Transaction'}
            </Button>
          </div>
        </aside>
      </div>

      <ReceiptDialog
        sale={receipt}
        settings={settings}
        onClose={() => setReceipt(null)}
      />
    </div>
  )
}
