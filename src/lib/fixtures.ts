/**
 * SweetSync Real Database Catalog & Seed Data
 *
 * Matches the exact tables, categories, products, and product_variants
 * in sweetsync.sql for Aying's Homemade Pastillas.
 *
 * CRITICAL RULES:
 * - Never invent fake product names, SKUs, or selling prices.
 * - Stock is ALWAYS derived from inventory_movement rows (sum of qty_change).
 * - product_variant does not store a duplicate stock column.
 */

export type Role = 'owner' | 'staff'

export type DbBranch = {
  branch_id: number
  branch_code: string
  branch_name: string
  address: string | null
  phone: string | null
  is_active: boolean
}

export type DbCategory = {
  category_id: number
  category_code: string
  category_name: string
}

export type DbProduct = {
  product_id: number
  product_code: string
  product_name: string
  category_id: number
  category_code: string
  category_name: string
  description: string | null
  /** Optional product photo URL persisted in MySQL product.photo_url */
  photo_url?: string | null
  /** Server-generated optimistic concurrency token */
  version_token?: string
}

export type DbProductVariant = {
  variant_id: number
  product_id: number
  product_code: string
  product_name: string
  category_id: number
  category_name: string
  sku: string
  variant_name: string
  price: number | null
  is_active: boolean
  /** Optional variant-specific photo URL persisted in MySQL product_variant.photo_url */
  photo_url?: string | null
  /** Calculated strictly from SUM(inventory_movement.qty_change) excluding test data */
  stock_qty: number
  movement_count: number
  /** Owner-only per-branch live stock breakdown keyed by branch_id */
  branch_stocks?: Record<number, number>
  /** Server-generated optimistic concurrency token */
  version_token?: string
}

export type DbVendor = {
  vendor_id: number
  first_name: string
  last_name: string
  phone: string | null
  email: string | null
  address: string | null
  date_registered: string
  /** Server-generated optimistic concurrency token */
  version_token?: string
}

export type DbAuditLog = {
  audit_id: number
  employee_id: number | null
  branch_id?: number | null
  branch_code?: string | null
  branch_name?: string | null
  employee_name: string
  employee_role: string
  action_type: string
  entity_type: string
  entity_id: string | number | null
  summary: string
  created_at: string
}

export type MovementType =
  | 'opening'
  | 'production'
  | 'restock'
  | 'sale'
  | 'return'
  | 'waste'
  | 'adjustment'

export type DbInventoryMovement = {
  movement_id: number
  variant_id: number
  sku: string
  variant_name: string
  product_id: number
  product_name: string
  employee_id: number
  employee_name: string
  branch_id?: number | null
  branch_code?: string | null
  branch_name?: string | null
  sale_item_id: number | null
  movement_date: string
  movement_type: MovementType
  qty_change: number
  remarks: string | null
  is_test_data?: boolean
}

export type DbPaymentMethod = 'cash' | 'gcash' | 'bank_transfer' | 'card' | 'other'
export type DbSaleStatus = 'draft' | 'completed' | 'voided'
export type XenditSessionStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'FAILED'
  | 'CANCELED'

export type DbXenditSession = {
  xendit_session_id: number
  sale_id: number
  reference_id: string
  payment_session_id: string | null
  payment_request_id: string | null
  payment_id: string | null
  mode: string
  session_status: XenditSessionStatus
  amount: number
  currency: string
  payment_channel: string | null
  payment_link_url: string | null
  expires_at: string | null
  paid_at: string | null
  last_webhook_event: string | null
  failure_reason: string | null
  created_at: string
  updated_at: string
}

export type DbSaleItem = {
  sale_item_id: number
  variant_id: number
  product_id: number
  sku: string
  product_name: string
  variant_name: string
  qty: number
  unit_price: number
}

export type DbPayment = {
  payment_id: number
  payment_date: string
  payment_method: DbPaymentMethod
  payment_type: 'payment' | 'refund'
  amount: number
  reference_no: string | null
}

export type DbSale = {
  sale_id: number
  receipt_no: string
  sale_date: string
  employee_id: number
  employee_name: string
  branch_id?: number | null
  branch_code?: string | null
  branch_name?: string | null
  branch_address?: string | null
  sale_status: DbSaleStatus
  subtotal: number
  discount: number
  total_due: number
  payment_method: DbPaymentMethod
  reference_no: string | null
  is_test_data?: boolean
  items: DbSaleItem[]
  payments: DbPayment[]
  cash_received?: number
  xendit_session?: DbXenditSession | null
}

export const DB_CATEGORIES: DbCategory[] = [
  { category_id: 1, category_code: 'BEST', category_name: 'Best Sellers' },
  { category_id: 2, category_code: 'NEW', category_name: 'New Products' },
  { category_id: 3, category_code: 'OTHER', category_name: 'Other Products' },
  { category_id: 4, category_code: 'DRINK', category_name: 'Drinks' },
]

const RAW_PRODUCTS: Array<[number, string, string, number, string | null]> = [
  [1, 'P001', 'Original Pastillas', 1, null],
  [2, 'P002', 'Toasted Pastillas', 1, null],
  [3, 'P003', 'Less Sugar Pastillas', 1, null],
  [4, 'P004', 'Hopia', 1, null],
  [5, 'P005', 'Pastillas Piyaya', 2, null],
  [6, 'P006', 'Marzipan Jar', 2, 'Marzipan with Pastillas Twist'],
  [7, 'P007', 'Macapuno Pack', 3, null],
  [8, 'P008', 'Macapuno Tub', 3, null],
  [9, 'P009', 'Polvoron in Box', 3, null],
  [10, 'P010', 'Kundol', 3, null],
  [11, 'P011', 'Biscocho', 3, null],
  [12, 'P012', 'Bagnet Chicharon Large', 3, null],
  [13, 'P013', 'Bagnet Chicharon Small', 3, null],
  [14, 'P014', 'Tuna Skin Chicharon', 3, null],
  [15, 'P015', 'Barquiron', 3, null],
  [16, 'P016', 'Barquiron Jar', 3, null],
  [17, 'P017', 'Butchiron', 3, null],
  [18, 'P018', 'Emy’s Boat Tart', 3, null],
  [19, 'P019', 'Assorted Sweets', 3, null],
  [20, 'P020', 'Lengua (Large)', 3, null],
  [21, 'P021', 'Puto Seko', 3, null],
  [22, 'P022', 'Dark Chocolate Crinkles', 3, null],
  [23, 'P023', 'Pusit', 3, null],
  [24, 'P024', 'Dilis', 3, null],
  [25, 'P025', 'Emy’s Sampaloc Jar', 3, null],
  [26, 'P026', 'Emy’s Sampaloc Pack', 3, null],
  [27, 'P027', 'Boart Tarts', 3, 'Verify product spelling with staff'],
  [28, 'P028', 'Yema Tower', 3, null],
  [29, 'P030', 'Dayap Juice', 4, null],
  [30, 'P031', 'C2 Solo', 4, null],
  [31, 'P032', 'Mineral Water', 4, null],
]

export const DB_PRODUCTS: DbProduct[] = RAW_PRODUCTS.map(([id, code, name, catId, desc]) => {
  const cat = DB_CATEGORIES.find((c) => c.category_id === catId) ?? DB_CATEGORIES[0]
  return {
    product_id: id,
    product_code: code,
    product_name: name,
    category_id: catId,
    category_code: cat.category_code,
    category_name: cat.category_name,
    description: desc,
  }
})

const RAW_VARIANTS: Array<[number, number, string, string, number, number]> = [
  [1, 1, 'SS-001-01', 'De Leche | Box of 30', 270.00, 1],
  [2, 1, 'SS-001-02', 'Assorted | Box of 30', 270.00, 1],
  [3, 1, 'SS-001-03', 'De Leche | Box of 15', 150.00, 1],
  [4, 1, 'SS-001-04', 'Assorted | Box of 15', 150.00, 1],
  [5, 2, 'SS-002-01', 'Regular | Box of 25', 260.00, 1],
  [6, 2, 'SS-002-02', 'Salted Caramel | Box of 25', 260.00, 1],
  [7, 2, 'SS-002-03', 'Pistachio | Box of 25', 260.00, 1],
  [8, 2, 'SS-002-04', 'Mint | Box of 25', 260.00, 1],
  [9, 2, 'SS-002-05', 'Assorted | Box of 25', 260.00, 1],
  [10, 3, 'SS-003-01', 'Box of 25', 260.00, 1],
  [11, 4, 'SS-004-01', 'Mongo | 8 pieces', 145.00, 1],
  [12, 4, 'SS-004-02', 'Mongo | 12 pieces', 220.00, 1],
  [13, 4, 'SS-004-03', 'Ube | 8 pieces', 145.00, 1],
  [14, 4, 'SS-004-04', 'Ube | 12 pieces', 220.00, 1],
  [15, 5, 'SS-005-01', 'Pistachio', 220.00, 1],
  [16, 5, 'SS-005-02', 'Dark Chocolate', 220.00, 1],
  [17, 5, 'SS-005-03', 'Ube', 220.00, 1],
  [18, 5, 'SS-005-04', 'Cheese Floss', 220.00, 1],
  [19, 5, 'SS-005-05', 'Assorted', 220.00, 1],
  [20, 6, 'SS-006-01', 'Standard Jar', 175.00, 1],
  [21, 7, 'SS-007-01', 'Standard', 200.00, 1],
  [22, 8, 'SS-008-01', 'Standard', 220.00, 1],
  [23, 9, 'SS-009-01', 'Standard', 150.00, 1],
  [24, 10, 'SS-010-01', 'Standard', 160.00, 1],
  [25, 11, 'SS-011-01', 'Standard', 110.00, 1],
  [26, 12, 'SS-012-01', 'Large', 170.00, 1],
  [27, 13, 'SS-013-01', 'Small', 140.00, 1],
  [28, 14, 'SS-014-01', 'Standard', 230.00, 1],
  [29, 15, 'SS-015-01', 'Standard', 100.00, 1],
  [30, 16, 'SS-016-01', 'Jar', 220.00, 1],
  [31, 17, 'SS-017-01', 'Standard', 230.00, 1],
  [32, 18, 'SS-018-01', 'Standard', 200.00, 1],
  [33, 19, 'SS-019-01', 'Standard', 250.00, 1],
  [34, 20, 'SS-020-01', 'Large', 210.00, 1],
  [35, 21, 'SS-021-01', 'Standard', 200.00, 1],
  [36, 22, 'SS-022-01', 'Standard', 200.00, 1],
  [37, 23, 'SS-023-01', 'Standard', 270.00, 1],
  [38, 24, 'SS-024-01', 'Standard', 230.00, 1],
  [51, 29, 'SS-030-01', 'Blue Ternate', 50.00, 1],
  [52, 29, 'SS-030-02', 'Hibiscus', 50.00, 1],
  [53, 29, 'SS-030-03', 'Malunggay', 50.00, 1],
  [54, 29, 'SS-030-04', 'Ginger & Turmeric', 50.00, 1],
  [55, 30, 'SS-031-01', 'Standard', 20.00, 1],
  [56, 31, 'SS-032-01', 'Standard', 25.00, 1],
  [57, 25, 'SS-025-01', 'Jar', 200.00, 1],
  [58, 26, 'SS-026-01', 'Pack', 150.00, 1],
  [59, 27, 'SS-027-01', 'Cheese', 220.00, 1],
  [60, 27, 'SS-027-02', 'Pistachio', 220.00, 1],
  [61, 28, 'SS-028-01', '35 pieces', 430.00, 1],
  [62, 28, 'SS-028-02', '15 pieces', 250.00, 1],
]

export const DB_VARIANTS_BASE: Omit<DbProductVariant, 'stock_qty' | 'movement_count'>[] = RAW_VARIANTS.map(
  ([variantId, productId, sku, variantName, price, isActive]) => {
    const prod = DB_PRODUCTS.find((p) => p.product_id === productId) ?? DB_PRODUCTS[0]
    return {
      variant_id: variantId,
      product_id: productId,
      product_code: prod.product_code,
      product_name: prod.product_name,
      category_id: prod.category_id,
      category_name: prod.category_name,
      sku,
      variant_name: variantName,
      price,
      is_active: isActive === 1,
    }
  }
)

/** Deterministic swatch color based on category & product_id */
export function getProductSwatch(categoryId: number, productId: number): string {
  const palettes: Record<number, string[]> = {
    1: ['hsl(38 75% 86%)', 'hsl(350 65% 88%)', 'hsl(34 70% 84%)', 'hsl(28 65% 84%)'],
    2: ['hsl(275 42% 86%)', 'hsl(42 80% 83%)', 'hsl(340 55% 87%)'],
    3: ['hsl(32 60% 85%)', 'hsl(24 55% 84%)', 'hsl(40 65% 85%)', 'hsl(18 50% 85%)'],
    4: ['hsl(195 65% 86%)', 'hsl(150 50% 85%)', 'hsl(45 85% 84%)'],
  }
  const list = palettes[categoryId] ?? palettes[3]
  return list[productId % list.length]
}

export type BusinessSettings = {
  name: string
  tagline: string
  location: string
  phone: string
  email: string
  established: number
  logoUrl: string
  receiptFooter: string
  receiptShowSku: boolean
  receiptShowCashier: boolean
  receiptPaperWidth: '80mm' | '58mm'
  defaultLowStockThreshold: number
  showOutOfStockInPos: boolean
  compactTables: boolean
}

export const DEFAULT_SETTINGS: BusinessSettings = {
  name: "Aying's Homemade Pastillas",
  tagline: 'Homemade Pastillas & Pasalubong Favorites',
  location: 'Cabiao, Nueva Ecija, Philippines',
  phone: '+63 917 555 1995',
  email: 'orders@ayingspastillas.ph',
  established: 1995,
  logoUrl: '/brand/sweetsync-logo.png',
  receiptFooter: 'Thank you for supporting our family business. Salamat po!',
  receiptShowSku: true,
  receiptShowCashier: true,
  receiptPaperWidth: '80mm',
  defaultLowStockThreshold: 10,
  showOutOfStockInPos: true,
  compactTables: false,
}

export const PAYMENT_METHOD_LABELS: Record<DbPaymentMethod, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  bank_transfer: 'Bank Transfer',
  card: 'Card',
  other: 'Other',
}

export const SALE_STATUS_LABELS: Record<DbSaleStatus, string> = {
  completed: 'Completed',
  draft: 'Draft / Pending',
  voided: 'Voided',
}

export const XENDIT_STATUS_LABELS: Record<XenditSessionStatus, string> = {
  ACTIVE: 'Xendit Pending',
  COMPLETED: 'Xendit Paid',
  EXPIRED: 'Xendit Expired',
  FAILED: 'Xendit Failed',
  CANCELED: 'Xendit Canceled',
}

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  opening: 'Opening Stock',
  production: 'Kitchen Production',
  restock: 'Supplier Restock',
  sale: 'Counter Sale',
  return: 'Returned / Voided Sale',
  waste: 'Damaged / Waste',
  adjustment: 'Manual Adjustment',
}
