/**
 * Centralized API Client for SweetSync
 *
 * All browser requests go through the same-origin `/api/proxy` route on the
 * TanStack Start server, which forwards them to the PHP backend (`PHP_API_URL`)
 * and keeps `PHPSESSID` as a first-party same-origin cookie.
 * Database credentials, internal URLs, and secret keys are NEVER in the client.
 */

import type {
  DbAuditLog,
  DbCategory,
  DbInventoryMovement,
  DbPaymentMethod,
  DbProduct,
  DbProductVariant,
  DbSale,
  DbSaleStatus,
  DbVendor,
  DbXenditSession,
  MovementType,
} from './fixtures'

export const API_URL = '/api/proxy'

const CSRF_HEADER_VALUE = 'SweetSync'

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export type ApiUser = {
  employee_id: number
  name: string
  username: string
  role: 'owner' | 'staff'
  is_active: boolean
}

export type BootstrapPayload = {
  user: ApiUser | null
  categories?: DbCategory[]
  products?: DbProduct[]
  variants?: DbProductVariant[]
  vendors?: DbVendor[]
  movements?: DbInventoryMovement[]
  sales?: DbSale[]
  xendit_enabled?: boolean
  xendit_key_configured?: boolean
  xendit_table_ready?: boolean
}

export type XenditPreferredMethod = 'gcash' | 'bank_transfer' | 'card'

export type XenditSessionCreateInput = {
  items?: Array<{ variant_id: number; qty: number }>
  discount?: number
  reference_no?: string | null
  allow_override?: boolean
  client_request_id?: string
  retry_sale_id?: number
  preferred_method?: XenditPreferredMethod | null
  customer_name?: string | null
  customer_email?: string | null
  customer_phone?: string | null
}

export type XenditSessionCreateResponse = {
  reused?: boolean
  sale_id: number
  receipt_no?: string
  session: DbXenditSession
  payment_link_url: string
  preferred_method?: XenditPreferredMethod | null
  allowed_payment_channels?: string[] | null
  channel_fallback?: boolean
  channel_fallback_reason?: string | null
  sales: DbSale[]
  movements: DbInventoryMovement[]
} & CatalogSnapshot

export type XenditSessionVerifyResponse = {
  sale_id: number
  session: DbXenditSession
  sale: DbSale | null
  sales: DbSale[]
  movements: DbInventoryMovement[]
} & CatalogSnapshot

export type CatalogSnapshot = {
  categories: DbCategory[]
  products: DbProduct[]
  variants: DbProductVariant[]
}

async function request<T>(
  action: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (body) {
    headers['Content-Type'] = 'application/json'
    headers['X-Requested-With'] = CSRF_HEADER_VALUE
  }
  const response = await fetch(
    `${API_URL}?action=${encodeURIComponent(action)}`,
    {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    },
  )
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.success === false) {
    throw new ApiError(
      payload.message || `Request failed (${response.status})`,
      response.status,
    )
  }
  return payload as T
}

async function requestForm<T>(
  action: string,
  formData: FormData,
): Promise<T> {
  const response = await fetch(
    `${API_URL}?action=${encodeURIComponent(action)}`,
    {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': CSRF_HEADER_VALUE,
      },
      body: formData,
    },
  )
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.success === false) {
    throw new ApiError(
      payload.message || `Upload failed (${response.status})`,
      response.status,
    )
  }
  return payload as T
}

export const api = {
  // Session & Employees
  bootstrap: () => request<BootstrapPayload>('bootstrap'),
  me: () => request<{ user: ApiUser | null }>('me'),
  login: (username: string, password: string) =>
    request<{ user: ApiUser }>('login', { username, password }),
  logout: () => request<{ success: boolean }>('logout', {}),
  users: () => request<{ users: ApiUser[] }>('users'),
  createUser: (input: {
    name: string
    username: string
    password: string
    role: 'owner' | 'staff'
  }) => request<{ user: ApiUser }>('create_user', input),
  toggleUserStatus: (employee_id: number, is_active: boolean) =>
    request<{ user: ApiUser }>('toggle_user_status', {
      employee_id,
      is_active,
    }),
  changePassword: (input: { current_password: string; new_password: string }) =>
    request<{ message: string }>('change_password', input),
  updateProfile: (input: { name: string }) =>
    request<{ user: ApiUser }>('update_profile', input),
  auditLogs: () =>
    request<{ audit_enabled: boolean; logs: DbAuditLog[] }>('audit_logs'),

  // Vendors (Suppliers)
  vendors: () => request<{ vendors: DbVendor[] }>('vendors'),
  saveVendor: (input: {
    vendor_id?: number | null
    first_name: string
    last_name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    date_registered?: string
    expected_version?: string
  }) => request<{ vendor: DbVendor }>('vendor_save', input),
  deleteVendor: (vendor_id: number) =>
    request<{ vendor_id: number }>('vendor_delete', { vendor_id }),

  // Products & Variants
  catalog: () => request<CatalogSnapshot>('catalog'),
  saveProduct: (input: {
    product_id?: number | null
    product_code: string
    product_name: string
    category_id: number
    description?: string | null
    expected_version?: string
  }) => request<{ product_id: number } & CatalogSnapshot>('product_save', input),
  uploadProductPhoto: (product_id: number, file: File) => {
    const formData = new FormData()
    formData.append('product_id', String(product_id))
    formData.append('photo', file)
    return requestForm<
      { product_id: number; photo_url: string } & CatalogSnapshot
    >('product_photo_upload', formData)
  },
  deleteProductPhoto: (product_id: number) =>
    request<{ product_id: number; photo_url: null } & CatalogSnapshot>(
      'product_photo_delete',
      { product_id },
    ),
  saveVariant: (input: {
    variant_id?: number | null
    product_id: number
    sku: string
    variant_name: string
    price: number | null
    is_active: boolean
    expected_version?: string
  }) => request<{ variant_id: number } & CatalogSnapshot>('variant_save', input),
  uploadVariantPhoto: (variant_id: number, file: File) => {
    const formData = new FormData()
    formData.append('variant_id', String(variant_id))
    formData.append('photo', file)
    return requestForm<
      { variant_id: number; photo_url: string } & CatalogSnapshot
    >('variant_photo_upload', formData)
  },
  deleteVariantPhoto: (variant_id: number) =>
    request<{ variant_id: number; photo_url: null } & CatalogSnapshot>(
      'variant_photo_delete',
      { variant_id },
    ),
  toggleVariant: (variant_id: number, is_active: boolean) =>
    request<{ variant_id: number } & CatalogSnapshot>('variant_toggle', {
      variant_id,
      is_active,
    }),

  // Inventory Movements
  movements: () => request<{ movements: DbInventoryMovement[] }>('movements'),
  createMovement: (input: {
    variant_id: number
    movement_type: Exclude<MovementType, 'sale'>
    qty_change: number
    remarks?: string | null
  }) =>
    request<
      {
        movement_id: number
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('movement_create', input),

  // Sales & Payments
  sales: () => request<{ sales: DbSale[] }>('sales'),
  createSale: (input: {
    items: Array<{ variant_id: number; qty: number; unit_price?: number }>
    sale_status: Exclude<DbSaleStatus, 'voided'>
    payment_method: DbPaymentMethod
    discount?: number
    reference_no?: string | null
    allow_override?: boolean
    client_request_id?: string
  }) =>
    request<
      {
        sale_id: number
        sales: DbSale[]
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('sale_create', input),
  updateSaleStatus: (input: {
    sale_id: number
    sale_status: DbSaleStatus
    payment_method?: DbPaymentMethod
  }) =>
    request<
      {
        sale_id: number
        sales: DbSale[]
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('sale_status', input),

  // Xendit Payment Sessions (TEST MODE ONLY)
  createXenditSession: (input: XenditSessionCreateInput) =>
    request<XenditSessionCreateResponse>('xendit_session_create', input),
  verifyXenditSession: (input: { sale_id?: number; reference_id?: string }) =>
    request<XenditSessionVerifyResponse>('xendit_session_verify', input),
}
