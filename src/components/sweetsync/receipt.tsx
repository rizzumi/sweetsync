import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '@tanstack/react-router'
import { Printer } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LogoMark } from '@/components/sweetsync/brand'
import {
  PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  type BusinessSettings,
  type DbSale,
} from '@/lib/fixtures'
import { formatDateTime, formatPeso } from '@/lib/format'

function ReceiptSheet({
  sale,
  settings,
}: {
  sale: DbSale
  settings: BusinessSettings
}) {
  const branchLocation = sale.branch_address || settings.location
  const branchLabel =
    sale.branch_name ??
    (sale.is_test_data ? 'Unassigned (Legacy Test)' : null)

  return (
    <div className="receipt font-mono text-[13px] leading-snug text-foreground">
      <div className="flex flex-col items-center text-center font-sans">
        <LogoMark className="h-14 w-14" logoUrl={settings.logoUrl} />
        <p className="mt-2.5 text-[16px] font-bold">{settings.name}</p>
        {sale.branch_name ? (
          <p className="text-[12.5px] font-semibold text-foreground">
            {sale.branch_name}
          </p>
        ) : null}
        <p className="text-[12px] text-muted-foreground">{branchLocation}</p>
        {settings.phone ? (
          <p className="text-[11.5px] text-muted-foreground">
            {settings.phone}
          </p>
        ) : null}
      </div>

      {sale.is_test_data ? (
        <div className="mt-3 rounded border border-dashed border-warning/60 bg-warning-soft/50 px-2.5 py-1.5 text-center font-sans text-[10.5px] font-semibold uppercase tracking-wide text-warning">
          {sale.branch_id == null
            ? 'Archived Test Record · Excluded From Live Reports'
            : 'Test Mode Record · Excluded From Live Reports'}
        </div>
      ) : null}

      <div className="my-3.5 border-t border-dashed" />

      <div className="space-y-1 text-[12.5px] text-muted-foreground">
        <p className="flex justify-between gap-2">
          <span>Receipt no.</span>
          <span className="font-semibold text-foreground">
            {sale.receipt_no}
          </span>
        </p>
        <p className="flex justify-between gap-2">
          <span>Date</span>
          <span className="text-right text-foreground">
            {formatDateTime(sale.sale_date)}
          </span>
        </p>
        {branchLabel ? (
          <p className="flex justify-between gap-2">
            <span>Branch</span>
            <span className="text-right font-medium text-foreground">
              {branchLabel}
            </span>
          </p>
        ) : null}
        <p className="flex justify-between gap-2">
          <span>Transaction</span>
          <span className="text-foreground">Walk-in counter</span>
        </p>
        {settings.receiptShowCashier ? (
          <p className="flex justify-between gap-2">
            <span>Cashier</span>
            <span className="text-right text-foreground">
              {sale.employee_name}
            </span>
          </p>
        ) : null}
      </div>

      <div className="my-3.5 border-t border-dashed" />

      <ul className="space-y-2">
        {sale.items.map((item) => (
          <li
            key={item.sale_item_id || item.variant_id}
            className="break-inside-avoid"
          >
            <p className="font-sans text-[13.5px] font-semibold">
              {item.product_name}{' '}
              <span className="font-normal text-muted-foreground">
                ({item.variant_name})
              </span>
            </p>
            {settings.receiptShowSku ? (
              <p className="text-[11px] text-muted-foreground">
                SKU: {item.sku}
              </p>
            ) : null}
            <p className="flex justify-between gap-2 text-muted-foreground">
              <span>
                {item.qty} × {formatPeso(item.unit_price)}
              </span>
              <span className="tabular font-medium text-foreground">
                {formatPeso(item.qty * item.unit_price)}
              </span>
            </p>
          </li>
        ))}
      </ul>

      <div className="my-3.5 border-t border-dashed" />

      <div className="break-inside-avoid space-y-1 text-[12.5px]">
        <p className="flex justify-between gap-2 text-muted-foreground">
          <span>Subtotal</span>
          <span className="tabular">{formatPeso(sale.subtotal)}</span>
        </p>
        {sale.discount > 0 ? (
          <p className="flex justify-between gap-2 text-success">
            <span>Discount</span>
            <span className="tabular">-{formatPeso(sale.discount)}</span>
          </p>
        ) : null}
        <p className="flex justify-between gap-2 pt-1 text-[16px] font-bold">
          <span>Total Due</span>
          <span className="tabular">{formatPeso(sale.total_due)}</span>
        </p>
      </div>

      <div className="break-inside-avoid">
        <p className="mt-1.5 flex justify-between gap-2 text-[12.5px] text-muted-foreground">
          <span>
            {PAYMENT_METHOD_LABELS[sale.payment_method] ?? sale.payment_method}
          </span>
          <span>{SALE_STATUS_LABELS[sale.sale_status]}</span>
        </p>
        {sale.cash_received !== undefined &&
        sale.cash_received >= sale.total_due ? (
          <div className="mt-1 space-y-0.5 text-[12.5px] text-muted-foreground">
            <p className="flex justify-between gap-2">
              <span>Cash received</span>
              <span className="tabular">{formatPeso(sale.cash_received)}</span>
            </p>
            <p className="flex justify-between gap-2 font-semibold text-foreground">
              <span>Change</span>
              <span className="tabular">
                {formatPeso(sale.cash_received - sale.total_due)}
              </span>
            </p>
          </div>
        ) : null}
        {sale.xendit_session?.session_status === 'COMPLETED' ? (
          <p className="mt-1 flex justify-between gap-2 text-[11.5px] text-muted-foreground">
            <span>Gateway</span>
            <span className="text-right font-medium text-foreground">
              Xendit (Test Mode
              {sale.xendit_session.payment_channel
                ? ` · ${sale.xendit_session.payment_channel}`
                : ''}
              )
            </span>
          </p>
        ) : null}
        {sale.reference_no ? (
          <p className="mt-1.5 text-[11.5px] text-muted-foreground">
            Ref / Note: {sale.reference_no}
          </p>
        ) : null}
        <div className="my-3.5 border-t border-dashed" />
        <p className="text-center font-sans text-[12px] text-muted-foreground">
          {settings.receiptFooter}
        </p>
      </div>
    </div>
  )
}

export function ReceiptDialog({
  sale,
  settings,
  onClose,
}: {
  sale: DbSale | null
  settings: BusinessSettings
  onClose: () => void
}) {
  const paperWidth = settings.receiptPaperWidth === '58mm' ? '58mm' : '80mm'

  useEffect(() => {
    if (!sale || typeof document === 'undefined') return
    document.body.classList.add('receipt-dialog-open')
    return () => {
      document.body.classList.remove('receipt-dialog-open')
    }
  }, [sale])

  const handlePrint = () => {
    if (typeof window === 'undefined') return
    window.print()
  }

  return (
    <>
      <Dialog open={Boolean(sale)} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-md print:hidden">
          <DialogHeader className="sr-only">
            <DialogTitle>Receipt {sale?.receipt_no}</DialogTitle>
            <DialogDescription>
              Printable receipt for this sale
            </DialogDescription>
          </DialogHeader>
          {sale ? <ReceiptSheet sale={sale} settings={settings} /> : null}
          <DialogFooter className="print:hidden">
            <Button variant="outline" asChild>
              <Link to="/sales" onClick={onClose}>
                View sales history
              </Link>
            </Button>
            <Button type="button" onClick={handlePrint}>
              <Printer /> Print receipt
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {sale && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="receipt-print-root hidden print:block"
              data-paper-width={paperWidth}
              aria-hidden="true"
            >
              <style media="print">{`@page { margin: 3mm; size: ${paperWidth} auto; }`}</style>
              <ReceiptSheet sale={sale} settings={settings} />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
