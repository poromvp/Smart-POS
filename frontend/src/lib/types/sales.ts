export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "COMPLETED"
  | "CANCELLED";

export type ItemKdsStatus = "PENDING" | "COOKING" | "READY" | "SERVED";

export type OrderType = "DINE_IN" | "TAKE_AWAY" | "DELIVERY";

export type PaymentStatus = "UNPAID" | "PAID" | "REFUNDED";

export type PaymentMethod = "CASH" | "VIETQR" | "CREDIT_CARD" | "VNPAY";

export interface OrderItemResponse {
  id: number;
  productId: number;
  variantId?: number | null;
  modifierOptionIds?: number[];
  itemId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  modifierTotal: number;
  toppings?: string | null;
  sweetness?: string | null;
  note?: string | null;
  subTotal: number;
  kdsStatus?: ItemKdsStatus;
  createdAt?: string;
}

export interface OrderResponse {
  id: number;
  orderCode: string;
  tableId?: number | null;
  tableNumber: string;
  staffId?: number | null;
  orderType: OrderType;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod | null;
  customerId?: number | null;
  customerName?: string | null;
  customerPhone?: string | null;
  promotionId?: number | null;
  promotionCode?: string | null;
  promotionName?: string | null;
  subtotal?: number;
  discountAmount?: number;
  pointsDiscountAmount?: number;
  totalAmount: number;
  note?: string | null;
  cancelReason?: string | null;
  cancelledBy?: string | null;
  version?: number;
  paidAt?: string | null;
  cashReceived?: number | null;
  changeAmount?: number | null;
  transactionRef?: string | null;
  payments?: PaymentRecordResponse[];
  items: OrderItemResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecordResponse {
  id: number;
  paymentMethod: PaymentMethod;
  amount: number;
  status: PaymentStatus;
  transactionRef?: string | null;
  paidAt?: string | null;
  cashReceived?: number | null;
  changeAmount?: number | null;
  verifiedBy?: string | null;
  note?: string | null;
  createdAt?: string | null;
}

export interface CreateOrderItemRequest {
  productId: number;
  variantId?: number;
  modifierOptionIds?: number[];
  itemId?: string;
  name: string;
  quantity: number;
  basePrice: number;
  modifierTotal?: number;
  toppings?: string[];
  sweetness?: string;
  note?: string;
}

export interface CreateOrderRequest {
  tableId?: number;
  tableNumber?: string;
  staffId?: number;
  orderType?: OrderType;
  note?: string;
  customerId?: number;
  customerPhone?: string;
  promotionCode?: string;
  pointsToRedeem?: number;
  items: CreateOrderItemRequest[];
}

export interface CheckoutOrderRequest {
  paymentMethod: PaymentMethod;
  customerId?: number;
  customerPhone?: string;
  promotionCode?: string;
  pointsToRedeem?: number;
  staffId?: number;
  cashReceived?: number;
  transactionRef?: string;
  paymentNote?: string;
}

export interface InstantCheckoutRequest {
  tableId?: number;
  tableNumber?: string;
  staffId?: number;
  orderType?: OrderType;
  note?: string;
  customerId?: number;
  customerPhone?: string;
  promotionCode?: string;
  pointsToRedeem?: number;
  items: CreateOrderItemRequest[];
  paymentMethod: PaymentMethod;
  cashReceived?: number;
  transactionRef?: string;
  paymentNote?: string;
}

export interface RefundOrderRequest {
  reason: string;
  restoreInventory?: boolean;
}

export interface PaymentSettingsResponse {
  id?: number;
  bankId: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  template: string;
  isActive: boolean;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export interface PaymentSettingsRequest {
  bankId: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  template?: string;
  isActive?: boolean;
}

export interface UpdateOrderStatusRequest {
  status: OrderStatus;
}

export interface UpdatePaymentRequest {
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
}

export interface TransferTableRequest {
  targetTableNumber: string;
}

export interface MergeTableRequest {
  targetOrderId: number;
}

export interface SplitOrderItemRequest {
  orderItemId: number;
  quantity: number;
}

export interface SplitTableRequest {
  targetTableNumber: string;
  items: SplitOrderItemRequest[];
}

export interface SplitOrderResponse {
  sourceOrder: OrderResponse;
  targetOrder: OrderResponse;
}

export interface CreateVnPayUrlRequest {
  orderId?: number;
  tableId?: number;
  tableNumber?: string;
  staffId?: number;
  orderType?: OrderType;
  note?: string;
  customerId?: number;
  customerPhone?: string;
  promotionCode?: string;
  pointsToRedeem?: number;
  items?: CreateOrderItemRequest[];
  returnUrl?: string;
  bankCode?: string;
}

export interface VnPayCreateResponse {
  paymentUrl: string;
  txnRef: string;
  orderId: number;
  orderCode: string;
  amount: number;
}

export interface VnPayCallbackResponse {
  success: boolean;
  responseCode: string;
  message: string;
  txnRef?: string | null;
  bankCode?: string | null;
  transactionNo?: string | null;
  order?: OrderResponse | null;
}

export interface PageResponse<T> {
  content: T[];
  pageNumber: number;
  pageSize: number;
  totalElements: number;
  totalPages: number;
  last: boolean;
}

export interface TopSellingItemDto {
  name: string;
  quantity: number;
  revenue: number;
}

export interface HourlyRevenueDto {
  hour: number;
  revenue: number;
  orderCount: number;
}

export interface SalesStatisticsResponse {
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  topSellingItems: TopSellingItemDto[];
  hourlyRevenue: HourlyRevenueDto[];
}

// ==================== KHÁCH HÀNG & TÍCH ĐIỂM (LOYALTY) ====================

export interface CustomerResponse {
  id: number;
  phone: string;
  fullName?: string | null;
  currentPoints: number;
  totalSpent: number;
  createdAt: string;
}

export interface CustomerCreateRequest {
  phone: string;
  fullName?: string;
}

export interface PointTransactionResponse {
  id: number;
  customerId: number;
  orderId?: number | null;
  orderCode?: string | null;
  pointsChange: number;
  type: string;
  createdAt: string;
}

// ==================== KHUYẾN MÃI (PROMOTIONS) ====================

export interface PromotionResponse {
  id: number;
  code: string;
  name: string;
  discountPercent: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
  startDate: string;
  endDate: string;
  usageLimit?: number | null;
  usedCount: number;
  isActive: boolean;
}

export interface PromotionCreateRequest {
  code: string;
  name: string;
  discountPercent: number;
  maxDiscountAmount?: number;
  minOrderAmount?: number;
  startDate: string;
  endDate: string;
  usageLimit?: number;
  isActive?: boolean;
}

export interface ApplyPromotionRequest {
  code: string;
  orderAmount?: number;
  subtotal?: number;
}

export interface ApplyPromotionResponse {
  code: string;
  name: string;
  discountPercent: number;
  discountAmount: number;
  finalAmount: number;
  valid?: boolean;
  message?: string;
}
