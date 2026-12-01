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

export function ReceiptDialog({
  sale,
  settings,
  onClose,
}: {
  sale: DbSale | null
  settings: BusinessSettings
  onClose: () => void
}) {
  return (
    <Dialog open={Boolean(sale)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="sr-only">
          <DialogTitle>Receipt {sale?.receipt_no}</DialogTitle>
          <DialogDescription>Printable receipt for this sale</DialogDescription>
        </DialogHeader>
        {sale ? (
          <div className="receipt font-mono text-[13px]">
            <div className="flex flex-col items-center text-center font-sans">
              <LogoMark className="h-14 w-14" logoUrl={settings.logoUrl} />
              <p className="mt-2.5 text-[16px] font-bold">{settings.name}</p>
              <p className="text-[12px] text-muted-foreground">
                {settings.location}
              </p>
              {settings.phone ? (
                <p className="text-[11.5px] text-muted-foreground">
                  {settings.phone}
                </p>
              ) : null}
            </div>
            <div className="my-3.5 border-t border-dashed" />
            <div className="space-y-1 text-[12.5px] text-muted-foreground">
              <p className="flex justify-between">
                <span>Receipt no.</span>
                <span className="font-semibold text-foreground">
                  {sale.receipt_no}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Date</span>
                <span className="text-foreground">
                  {formatDateTime(sale.sale_date)}
                </span>
              </p>
              <p className="flex justify-between">
                <span>Transaction</span>
                <span className="text-foreground">Walk-in counter</span>
              </p>
              {settings.receiptShowCashier ? (
                <p className="flex justify-between">
                  <span>Cashier</span>
                  <span className="text-foreground">{sale.employee_name}</span>
                </p>
              ) : null}
            </div>
            <div className="my-3.5 border-t border-dashed" />
            <ul className="space-y-2">
              {sale.items.map((item) => (
                <li key={item.variant_id}>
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
                  <p className="flex justify-between text-muted-foreground">
                    <span>
                      {item.qty} × {formatPeso(item.unit_price)}
                    </span>
                    <span className="font-medium text-foreground">
                      {formatPeso(item.qty * item.unit_price)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
            <div className="my-3.5 border-t border-dashed" />
            <div className="space-y-1 text-[12.5px]">
              <p className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatPeso(sale.subtotal)}</span>
              </p>
              {sale.discount > 0 ? (
                <p className="flex justify-between text-success">
                  <span>Discount</span>
                  <span>-{formatPeso(sale.discount)}</span>
                </p>
              ) : null}
              <p className="flex justify-between pt-1 text-[16px] font-bold">
                <span>Total Due</span>
                <span>{formatPeso(sale.total_due)}</span>
              </p>
            </div>
            <p className="mt-1.5 flex justify-between text-[12.5px] text-muted-foreground">
              <span>
                {PAYMENT_METHOD_LABELS[sale.payment_method] ??
                  sale.payment_method}
              </span>
              <span>{SALE_STATUS_LABELS[sale.sale_status]}</span>
            </p>
            {sale.cash_received !== undefined &&
            sale.cash_received >= sale.total_due ? (
              <div className="mt-1 space-y-0.5 text-[12.5px] text-muted-foreground">
                <p className="flex justify-between">
                  <span>Cash received</span>
                  <span>{formatPeso(sale.cash_received)}</span>
                </p>
                <p className="flex justify-between font-semibold text-foreground">
                  <span>Change</span>
                  <span>{formatPeso(sale.cash_received - sale.total_due)}</span>
                </p>
              </div>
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
        ) : null}
        <DialogFooter className="print:hidden">
          <Button variant="outline" asChild>
            <Link to="/sales" onClick={onClose}>
              View sales history
            </Link>
          </Button>
          <Button onClick={() => window.print()}>
            <Printer /> Print receipt
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
