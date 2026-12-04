import { getAccessToken, setAccessToken, clearAccessToken } from "./token-manager.ts";
import { wsManager } from "./websocket.ts";
import type {
  ApiResponse,
  CategoryMenuResponse,
  CategoryResponse,
  CategoryRequest,
  ProductDetailResponse,
  ProductCreateRequest,
  ProductUpdateRequest,
  ModifierGroupResponse,
  ModifierGroupCreateRequest,
  ModifierGroupUpdateRequest,
  ModifierOptionInput,
  ModifierOptionResponse,
} from "./types/menu.ts";
import type {
  IngredientResponse,
  IngredientCreateRequest,
  IngredientUpdateRequest,
  RecipeResponse,
  ProductRecipeRequest,
  ProductSummaryResponse,
  LowStockAlertResponse,
  InventoryTransactionResponse,
  InventoryAdjustmentRequest,
  InventoryAdjustmentResponse,
} from "./types/inventory.ts";
import type {
  SupplierResponse,
  SupplierCreateRequest,
  SupplierUpdateRequest,
  PurchaseOrderResponse,
  PurchaseOrderCreateRequest,
  PurchaseOrderUpdateRequest,
} from "./types/purchasing.ts";
import type {
  OrderStatus,
  ItemKdsStatus,
  OrderType,
  PaymentStatus,
  PaymentMethod,
  OrderItemResponse,
  OrderResponse,
  CreateOrderRequest,
  CreateOrderItemRequest,
  CheckoutOrderRequest,
  InstantCheckoutRequest,
  RefundOrderRequest,
  PaymentSettingsResponse,
  PaymentSettingsRequest,
  UpdateOrderStatusRequest,
  UpdatePaymentRequest,
  TransferTableRequest,
  MergeTableRequest,
  SplitTableRequest,
  SplitOrderResponse,
  PageResponse,
  SalesStatisticsResponse,
  CustomerResponse,
  CustomerCreateRequest,
  PointTransactionResponse,
  PromotionResponse,
  PromotionCreateRequest,
  ApplyPromotionRequest,
  ApplyPromotionResponse,
  CreateVnPayUrlRequest,
  VnPayCreateResponse,
  VnPayCallbackResponse,
} from "./types/sales.ts";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "/api/catalog";
export const SALES_API_BASE_URL =
  process.env.NEXT_PUBLIC_SALES_API_URL || "/api/sales";


let isRefreshing = false;
let refreshSubscribers: ((token: string | null) => void)[] = [];

function subscribeTokenRefresh(cb: (token: string | null) => void) {
  refreshSubscribers.push(cb);
}

function onRefreshed(token: string | null) {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
}

export async function customFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const urlString =
    typeof input === "string"
      ? input
      : input instanceof URL
      ? input.toString()
      : (input as Request).url;
  const isAuthEndpoint =
    urlString.includes("/api/auth/login") ||
    urlString.includes("/api/auth/refresh");

  const headers = new Headers(init?.headers || {});
  const token = typeof window !== "undefined" ? getAccessToken() : null;
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(input, {
    ...init,
    headers,
    credentials: init?.credentials ?? "include",
  });

  if (response.status === 401 && !isAuthEndpoint && typeof window !== "undefined") {
    if (!isRefreshing) {
      isRefreshing = true;
      try {
        const refreshRes = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "include",
        });

        if (refreshRes.ok) {
          const data = await refreshRes.json();
          if (data.accessToken) {
            setAccessToken(data.accessToken);
            wsManager.setAuthToken(data.accessToken);
            onRefreshed(data.accessToken);

            const retryHeaders = new Headers(init?.headers || {});
            retryHeaders.set("Authorization", `Bearer ${data.accessToken}`);
            return fetch(input, {
              ...init,
              headers: retryHeaders,
              credentials: init?.credentials ?? "include",
            });
          }
        }
        clearAccessToken();
        wsManager.setAuthToken(null);
        onRefreshed(null);
      } catch {
        clearAccessToken();
        wsManager.setAuthToken(null);
        onRefreshed(null);
      } finally {
        isRefreshing = false;
      }
    } else {
      return new Promise<Response>((resolve, reject) => {
        subscribeTokenRefresh((newToken) => {
          if (newToken) {
            const retryHeaders = new Headers(init?.headers || {});
            retryHeaders.set("Authorization", `Bearer ${newToken}`);
            fetch(input, {
              ...init,
              headers: retryHeaders,
              credentials: init?.credentials ?? "include",
            })
              .then(resolve)
              .catch(reject);
          } else {
            resolve(response);
          }
        });
      });
    }
  }

  return response;
}

async function handleDirectResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let errorMsg = `Lỗi HTTP ${res.status}`;
    try {
      const errorJson = await res.json();
      errorMsg =
        errorJson.message ||
        errorJson.detail ||
        errorJson.title ||
        errorMsg;
    } catch {
      // ignore JSON parse error
    }
    throw new Error(errorMsg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let errorMsg = `Lỗi HTTP ${res.status}`;
    try {
      const errorJson = await res.json();
      if (
        errorJson.errors &&
        typeof errorJson.errors === "object" &&
        Object.keys(errorJson.errors).length > 0
      ) {
        const fieldErrors = Object.entries(errorJson.errors)
          .map(([field, msg]) => `${field}: ${msg}`)
          .join("; ");
        errorMsg =
          fieldErrors ||
          errorJson.detail ||
          errorJson.message ||
          errorJson.title ||
          errorMsg;
      } else {
        errorMsg =
          errorJson.detail ||
          errorJson.message ||
          errorJson.title ||
          errorMsg;
      }
    } catch {
      // Bỏ qua lỗi parse JSON
    }
    throw new Error(errorMsg);
  }
  const json: ApiResponse<T> = await res.json();
  return json.data;
}

/**
 * Lấy toàn bộ thực đơn theo danh mục (Menu POS / QR Order)
 */
export async function fetchMenu(): Promise<CategoryMenuResponse[]> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 10_000);

  try {
  const res = await customFetch(`${API_BASE_URL}/products/menu`, {
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
      signal: controller.signal,
  });
  return handleResponse<CategoryMenuResponse[]>(res);
  } finally {
    window.clearTimeout(timeoutId);
  }
}

// ==================== GIAI ĐOẠN 2.1: NGUYÊN LIỆU (INGREDIENT) ====================

export async function fetchIngredients(
  search?: string,
  activeOnly?: boolean
): Promise<IngredientResponse[]> {
  const params = new URLSearchParams();
  if (search) params.append("search", search);
  if (activeOnly !== undefined) params.append("activeOnly", String(activeOnly));
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await customFetch(`${API_BASE_URL}/ingredients${query}`, {
    cache: "no-store",
  });
  return handleResponse<IngredientResponse[]>(res);
}

export async function toggleIngredientStatus(
  id: number,
  isActive: boolean
): Promise<void> {
  const res = await customFetch(
    `${API_BASE_URL}/ingredients/${id}/status?isActive=${isActive}`,
    {
      method: "PATCH",
    }
  );
  return handleResponse<void>(res);
}

export async function createIngredient(
  data: IngredientCreateRequest
): Promise<IngredientResponse> {
  const res = await customFetch(`${API_BASE_URL}/ingredients`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<IngredientResponse>(res);
}

export async function updateIngredient(
  id: number,
  data: IngredientUpdateRequest
): Promise<IngredientResponse> {
  const res = await customFetch(`${API_BASE_URL}/ingredients/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<IngredientResponse>(res);
}

export async function deleteIngredient(id: number): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/ingredients/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

// ==================== GIAI ĐOẠN 2.2: CÔNG THỨC MÓN (RECIPE / BOM) ====================

export async function fetchProducts(): Promise<ProductSummaryResponse[]> {
  const res = await customFetch(`${API_BASE_URL}/products`, {
    cache: "no-store",
  });
  return handleResponse<ProductSummaryResponse[]>(res);
}

export async function fetchProductRecipe(productId: number): Promise<RecipeResponse> {
  const res = await customFetch(`${API_BASE_URL}/recipes/product/${productId}`, {
    cache: "no-store",
  });
  return handleResponse<RecipeResponse>(res);
}

export async function saveProductRecipe(
  productId: number,
  data: ProductRecipeRequest
): Promise<RecipeResponse> {
  const res = await customFetch(`${API_BASE_URL}/recipes/product/${productId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<RecipeResponse>(res);
}

// ==================== QUẢN LÝ THỰC ĐƠN & MÓN ĂN (CATALOG CRUD) ====================

export async function fetchProductDetail(id: number): Promise<ProductDetailResponse> {
  const res = await customFetch(`${API_BASE_URL}/products/${id}`, {
    cache: "no-store",
  });
  return handleResponse<ProductDetailResponse>(res);
}

export async function createProduct(data: ProductCreateRequest): Promise<ProductDetailResponse> {
  const res = await customFetch(`${API_BASE_URL}/products`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ProductDetailResponse>(res);
}

export async function updateProduct(
  id: number,
  data: ProductUpdateRequest
): Promise<ProductDetailResponse> {
  const res = await customFetch(`${API_BASE_URL}/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ProductDetailResponse>(res);
}

export async function toggleProductStatus(id: number, isActive: boolean): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/products/${id}/status?isActive=${isActive}`, {
    method: "PATCH",
  });
  return handleResponse<void>(res);
}

export async function deleteProduct(id: number): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/products/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function uploadProductImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await customFetch(`${API_BASE_URL}/files/upload`, {
    method: "POST",
    body: formData,
  });
  if (!res.ok) {
    let errorMsg = `Lỗi tải ảnh (${res.status})`;
    try {
      const errJson = await res.json();
      errorMsg = errJson.detail || errJson.message || errorMsg;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }
  const json = await res.json();
  return json.data.fileUrl;
}

export async function fetchCategories(activeOnly?: boolean): Promise<CategoryResponse[]> {
  const query = activeOnly ? "?activeOnly=true" : "";
  const res = await customFetch(`${API_BASE_URL}/categories${query}`, {
    cache: "no-store",
  });
  return handleResponse<CategoryResponse[]>(res);
}

export async function createCategory(data: CategoryRequest): Promise<CategoryResponse> {
  const res = await customFetch(`${API_BASE_URL}/categories`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<CategoryResponse>(res);
}

export async function updateCategory(id: number, data: CategoryRequest): Promise<CategoryResponse> {
  const res = await customFetch(`${API_BASE_URL}/categories/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<CategoryResponse>(res);
}

export async function toggleCategoryStatus(id: number, isActive: boolean): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/categories/${id}/status?isActive=${isActive}`, {
    method: "PATCH",
  });
  return handleResponse<void>(res);
}

export async function deleteCategory(id: number): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/categories/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function fetchModifierGroups(
  activeOnly?: boolean
): Promise<ModifierGroupResponse[]> {
  const query = activeOnly !== undefined ? `?activeOnly=${activeOnly}` : "";
  const res = await customFetch(`${API_BASE_URL}/modifier-groups${query}`, {
    cache: "no-store",
  });
  return handleResponse<ModifierGroupResponse[]>(res);
}

export async function toggleModifierGroupStatus(
  id: number,
  isActive: boolean
): Promise<void> {
  const res = await customFetch(
    `${API_BASE_URL}/modifier-groups/${id}/status?isActive=${isActive}`,
    {
      method: "PATCH",
    }
  );
  return handleResponse<void>(res);
}

export async function createModifierGroup(
  data: ModifierGroupCreateRequest
): Promise<ModifierGroupResponse> {
  const res = await customFetch(`${API_BASE_URL}/modifier-groups`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ModifierGroupResponse>(res);
}

export async function updateModifierGroup(
  id: number,
  data: ModifierGroupUpdateRequest
): Promise<ModifierGroupResponse> {
  const res = await customFetch(`${API_BASE_URL}/modifier-groups/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ModifierGroupResponse>(res);
}

export async function deleteModifierGroup(id: number): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/modifier-groups/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function addOptionToGroup(
  groupId: number,
  data: ModifierOptionInput
): Promise<ModifierOptionResponse> {
  const res = await customFetch(`${API_BASE_URL}/modifier-groups/${groupId}/options`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ModifierOptionResponse>(res);
}

export async function deleteOptionFromGroup(
  groupId: number,
  optionId: number
): Promise<void> {
  const res = await customFetch(
    `${API_BASE_URL}/modifier-groups/${groupId}/options/${optionId}`,
    {
      method: "DELETE",
    }
  );
  return handleResponse<void>(res);
}

// ==================== GIAI ĐOẠN 3: NHÀ CUNG CẤP & NHẬP KHO (PURCHASING) ====================

export async function fetchSuppliers(
  search?: string,
  activeOnly?: boolean
): Promise<SupplierResponse[]> {
  const params = new URLSearchParams();
  if (search?.trim()) params.append("search", search.trim());
  if (activeOnly) params.append("activeOnly", "true");
  const query = params.toString() ? `?${params.toString()}` : "";

  const res = await customFetch(`${API_BASE_URL}/suppliers${query}`, {
    cache: "no-store",
  });
  return handleResponse<SupplierResponse[]>(res);
}

export async function fetchSupplierDetail(id: number): Promise<SupplierResponse> {
  const res = await customFetch(`${API_BASE_URL}/suppliers/${id}`, {
    cache: "no-store",
  });
  return handleResponse<SupplierResponse>(res);
}

export async function createSupplier(
  data: SupplierCreateRequest
): Promise<SupplierResponse> {
  const res = await customFetch(`${API_BASE_URL}/suppliers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<SupplierResponse>(res);
}

export async function updateSupplier(
  id: number,
  data: SupplierUpdateRequest
): Promise<SupplierResponse> {
  const res = await customFetch(`${API_BASE_URL}/suppliers/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<SupplierResponse>(res);
}

export async function toggleSupplierStatus(
  id: number,
  isActive: boolean
): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/suppliers/${id}/status?isActive=${isActive}`, {
    method: "PATCH",
  });
  return handleResponse<void>(res);
}

export async function deleteSupplier(id: number): Promise<void> {
  const res = await customFetch(`${API_BASE_URL}/suppliers/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function fetchPurchaseOrders(params?: {
  status?: string;
  supplierId?: number;
  fromDate?: string;
  toDate?: string;
}): Promise<PurchaseOrderResponse[]> {
  const queryParams = new URLSearchParams();
  if (params?.status) queryParams.append("status", params.status);
  if (params?.supplierId) queryParams.append("supplierId", String(params.supplierId));
  if (params?.fromDate) queryParams.append("fromDate", params.fromDate);
  if (params?.toDate) queryParams.append("toDate", params.toDate);
  const query = queryParams.toString() ? `?${queryParams.toString()}` : "";

  const res = await customFetch(`${API_BASE_URL}/purchase-orders${query}`, {
    cache: "no-store",
  });
  return handleResponse<PurchaseOrderResponse[]>(res);
}

export async function fetchPurchaseOrderDetail(id: number): Promise<PurchaseOrderResponse> {
  const res = await customFetch(`${API_BASE_URL}/purchase-orders/${id}`, {
    cache: "no-store",
  });
  return handleResponse<PurchaseOrderResponse>(res);
}

export async function createPurchaseOrder(
  data: PurchaseOrderCreateRequest
): Promise<PurchaseOrderResponse> {
  const res = await customFetch(`${API_BASE_URL}/purchase-orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<PurchaseOrderResponse>(res);
}

export async function updatePurchaseOrder(
  id: number,
  data: PurchaseOrderUpdateRequest
): Promise<PurchaseOrderResponse> {
  const res = await customFetch(`${API_BASE_URL}/purchase-orders/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<PurchaseOrderResponse>(res);
}

export async function completePurchaseOrder(id: number): Promise<PurchaseOrderResponse> {
  const res = await customFetch(`${API_BASE_URL}/purchase-orders/${id}/complete`, {
    method: "PATCH",
  });
  return handleResponse<PurchaseOrderResponse>(res);
}

export async function cancelPurchaseOrder(id: number): Promise<PurchaseOrderResponse> {
  const res = await customFetch(`${API_BASE_URL}/purchase-orders/${id}/cancel`, {
    method: "PATCH",
  });
  return handleResponse<PurchaseOrderResponse>(res);
}

// ==================== GIAI ĐOẠN 4: CẢNH BÁO & SỔ THẺ KHO (AUDIT & ALERTS) ====================

export async function fetchLowStockAlerts(): Promise<LowStockAlertResponse[]> {
  const res = await customFetch(`${API_BASE_URL}/inventory/low-stock`, {
    cache: "no-store",
  });
  return handleResponse<LowStockAlertResponse[]>(res);
}

export async function fetchInventoryTransactions(params?: {
  ingredientId?: number;
  type?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
}): Promise<InventoryTransactionResponse[]> {
  const queryParams = new URLSearchParams();
  if (params?.ingredientId) queryParams.append("ingredientId", String(params.ingredientId));
  if (params?.type) queryParams.append("type", params.type);
  if (params?.search?.trim()) queryParams.append("search", params.search.trim());
  if (params?.fromDate) queryParams.append("fromDate", params.fromDate);
  if (params?.toDate) queryParams.append("toDate", params.toDate);
  const query = queryParams.toString() ? `?${queryParams.toString()}` : "";

  const res = await customFetch(`${API_BASE_URL}/inventory/transactions${query}`, {
    cache: "no-store",
  });
  return handleResponse<InventoryTransactionResponse[]>(res);
}

export async function adjustInventory(
  data: InventoryAdjustmentRequest
): Promise<InventoryAdjustmentResponse> {
  const res = await customFetch(`${API_BASE_URL}/inventory/adjust`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<InventoryAdjustmentResponse>(res);
}

// ==================== BÁN HÀNG & ĐƠN HÀNG (SALES SERVICE) ====================

export async function fetchOrders(params?: {
  status?: OrderStatus;
  tableNumber?: string;
}): Promise<OrderResponse[]> {
  const queryParams = new URLSearchParams();
  if (params?.status) queryParams.append("status", params.status);
  if (params?.tableNumber) queryParams.append("tableNumber", params.tableNumber);
  const query = queryParams.toString() ? `?${queryParams.toString()}` : "";

  const res = await customFetch(`${SALES_API_BASE_URL}/orders${query}`, {
    cache: "no-store",
  });
  return handleResponse<OrderResponse[]>(res);
}

export async function fetchOrderDetail(id: number): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}`, {
    cache: "no-store",
  });
  return handleResponse<OrderResponse>(res);
}

export async function fetchOrderByCode(orderCode: string): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/code/${orderCode}`, {
    cache: "no-store",
  });
  return handleResponse<OrderResponse>(res);
}

export async function createOrder(
  data: CreateOrderRequest
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<OrderResponse>(res);
}

export async function updateOrderStatus(
  id: number,
  status: OrderStatus
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  return handleResponse<OrderResponse>(res);
}

export async function completeOrder(id: number): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/complete`, {
    method: "POST",
  });
  return handleResponse<OrderResponse>(res);
}

export async function updateOrderPayment(
  id: number,
  data: UpdatePaymentRequest
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/payment`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<OrderResponse>(res);
}

export async function checkoutOrder(
  id: number,
  data: CheckoutOrderRequest
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<OrderResponse>(res);
}

export async function instantCheckoutOrder(
  data: InstantCheckoutRequest
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/instant-checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<OrderResponse>(res);
}

export async function syncOrderItems(
  id: number,
  items: CreateOrderItemRequest[]
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/items`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(items),
  });
  return handleResponse<OrderResponse>(res);
}

export async function refundOrder(
  id: number,
  data: RefundOrderRequest
): Promise<OrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/refund`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<OrderResponse>(res);
}

export async function fetchPaymentSettings(): Promise<PaymentSettingsResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/payment-settings`, {
    cache: "no-store",
  });
  return handleResponse<PaymentSettingsResponse>(res);
}

export async function updatePaymentSettings(
  data: PaymentSettingsRequest
): Promise<PaymentSettingsResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/payment-settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<PaymentSettingsResponse>(res);
}

export async function createVnPayPaymentUrl(
  data: CreateVnPayUrlRequest
): Promise<VnPayCreateResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/payments/vnpay/create-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<VnPayCreateResponse>(res);
}

export async function verifyVnPayReturn(
  rawQueryString: string
): Promise<VnPayCallbackResponse> {
  const cleanQuery = rawQueryString.startsWith("?")
    ? rawQueryString.slice(1)
    : rawQueryString;
  const res = await customFetch(
    `${SALES_API_BASE_URL}/payments/vnpay/verify-return?${cleanQuery}`,
    {
      cache: "no-store",
    }
  );
  return handleResponse<VnPayCallbackResponse>(res);
}

export async function addItemsToOrder(
  id: number,
  items: CreateOrderItemRequest[],
  promotionCode?: string
): Promise<OrderResponse> {
  const query = promotionCode
    ? `?promotionCode=${encodeURIComponent(promotionCode)}`
    : "";
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}/items${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(items),
  });
  return handleResponse<OrderResponse>(res);
}

export async function updateOrderItemKdsStatus(
  orderId: number,
  itemId: number,
  status: ItemKdsStatus
): Promise<OrderResponse> {
  const res = await customFetch(
    `${SALES_API_BASE_URL}/orders/${orderId}/items/${itemId}/kds-status?status=${status}`,
    {
      method: "PATCH",
    }
  );
  return handleResponse<OrderResponse>(res);
}

export async function cancelOrder(id: number, reason?: string): Promise<void> {
  const query = reason ? `?reason=${encodeURIComponent(reason)}` : "";
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${id}${query}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function transferOrderTable(
  orderId: number,
  targetTableNumber: string
): Promise<OrderResponse> {
  const payload: TransferTableRequest = { targetTableNumber };
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${orderId}/transfer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<OrderResponse>(res);
}

export async function mergeOrderTables(
  sourceOrderId: number,
  targetOrderId: number
): Promise<OrderResponse> {
  const payload: MergeTableRequest = { targetOrderId };
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${sourceOrderId}/merge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<OrderResponse>(res);
}

export async function splitOrderTable(
  orderId: number,
  payload: SplitTableRequest
): Promise<SplitOrderResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/${orderId}/split`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return handleResponse<SplitOrderResponse>(res);
}

export async function fetchPagedOrders(params?: {
  status?: OrderStatus | string;
  tableNumber?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  page?: number;
  size?: number;
  sort?: string;
}): Promise<PageResponse<OrderResponse>> {
  const queryParams = new URLSearchParams();
  if (params?.status && params.status !== "ALL") queryParams.append("status", params.status);
  if (params?.tableNumber) queryParams.append("tableNumber", params.tableNumber);
  if (params?.startDate) queryParams.append("startDate", params.startDate);
  if (params?.endDate) queryParams.append("endDate", params.endDate);
  if (params?.search) queryParams.append("search", params.search);
  queryParams.append("page", String(params?.page ?? 0));
  queryParams.append("size", String(params?.size ?? 20));
  if (params?.sort) queryParams.append("sort", params.sort);

  const res = await customFetch(`${SALES_API_BASE_URL}/orders?${queryParams.toString()}`, {
    cache: "no-store",
  });
  return handleResponse<PageResponse<OrderResponse>>(res);
}

export async function fetchSalesStatistics(
  period?: string
): Promise<SalesStatisticsResponse> {
  const query = period ? `?period=${encodeURIComponent(period)}` : "";
  const res = await customFetch(`${SALES_API_BASE_URL}/orders/statistics${query}`, {
    cache: "no-store",
  });
  return handleResponse<SalesStatisticsResponse>(res);
}


// ==================== KHÁCH HÀNG & TÍCH ĐIỂM (LOYALTY) ====================

export async function searchCustomerByPhone(phone: string): Promise<CustomerResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/customers/search?phone=${encodeURIComponent(phone)}`, {
    cache: "no-store",
  });
  return handleResponse<CustomerResponse>(res);
}

export async function createCustomer(data: CustomerCreateRequest): Promise<CustomerResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/customers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<CustomerResponse>(res);
}

export async function fetchCustomers(search?: string): Promise<CustomerResponse[]> {
  const query = search ? `?search=${encodeURIComponent(search)}` : "";
  const res = await customFetch(`${SALES_API_BASE_URL}/customers${query}`, {
    cache: "no-store",
  });
  return handleResponse<CustomerResponse[]>(res);
}

export async function fetchCustomerTransactions(customerId: number): Promise<PointTransactionResponse[]> {
  const res = await customFetch(`${SALES_API_BASE_URL}/customers/${customerId}/transactions`, {
    cache: "no-store",
  });
  return handleResponse<PointTransactionResponse[]>(res);
}

// ==================== KHUYẾN MÃI (PROMOTIONS) ====================

export async function fetchPromotions(activeOnly?: boolean): Promise<PromotionResponse[]> {
  const query = activeOnly !== undefined ? `?activeOnly=${activeOnly}` : "";
  const res = await customFetch(`${SALES_API_BASE_URL}/promotions${query}`, {
    cache: "no-store",
  });
  return handleResponse<PromotionResponse[]>(res);
}

export async function createPromotion(data: PromotionCreateRequest): Promise<PromotionResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/promotions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<PromotionResponse>(res);
}

export async function togglePromotionStatus(id: number, active: boolean): Promise<PromotionResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/promotions/${id}/status?active=${active}`, {
    method: "PUT",
  });
  return handleResponse<PromotionResponse>(res);
}

export async function deletePromotion(id: number): Promise<void> {
  const res = await customFetch(`${SALES_API_BASE_URL}/promotions/${id}`, {
    method: "DELETE",
  });
  return handleResponse<void>(res);
}

export async function applyPromotion(data: ApplyPromotionRequest): Promise<ApplyPromotionResponse> {
  const res = await customFetch(`${SALES_API_BASE_URL}/promotions/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleResponse<ApplyPromotionResponse>(res);
}


// ==================== IDENTITY SERVICE (USERS & ROLES) ====================

export interface UserSummary {
  id: number;
  username: string;
  fullName: string;
  phone: string;
  active: boolean;
  roleName: string;
  createdAt: string;
}

export interface RoleItem {
  id: number;
  name: string;
  description: string;
  isSystem: boolean;
}

export interface PermissionItem {
  id: number;
  code: string;
  name: string;
  module: string;
}

export interface RoleDetailItem {
  id: number;
  name: string;
  description: string;
  permissions: PermissionItem[];
}

export interface SpringPage<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

export async function fetchUsers(
  page = 0,
  size = 20
): Promise<SpringPage<UserSummary>> {
  const res = await customFetch(`/api/users?page=${page}&size=${size}`, {
    cache: "no-store",
  });
  return handleDirectResponse<SpringPage<UserSummary>>(res);
}

export async function createUser(data: {
  username: string;
  password: string;
  fullName: string;
  phone: string;
  roleId: number;
}): Promise<UserSummary> {
  const res = await customFetch("/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleDirectResponse<UserSummary>(res);
}

export async function updateUser(
  id: number,
  data: { fullName: string; phone: string }
): Promise<UserSummary> {
  const res = await customFetch(`/api/users/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleDirectResponse<UserSummary>(res);
}

export async function updateUserRole(
  id: number,
  roleId: number
): Promise<UserSummary> {
  const res = await customFetch(`/api/users/${id}/role`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roleId }),
  });
  return handleDirectResponse<UserSummary>(res);
}

export async function updateUserStatus(
  id: number,
  active: boolean
): Promise<UserSummary> {
  const res = await customFetch(`/api/users/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ active }),
  });
  return handleDirectResponse<UserSummary>(res);
}

export async function adminResetPassword(
  id: number,
  newPassword: string
): Promise<void> {
  const res = await customFetch(`/api/users/${id}/password-reset`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ newPassword }),
  });
  return handleDirectResponse<void>(res);
}

export async function fetchRoles(
  page = 0,
  size = 100
): Promise<SpringPage<RoleItem>> {
  const res = await customFetch(`/api/roles?page=${page}&size=${size}`, {
    cache: "no-store",
  });
  return handleDirectResponse<SpringPage<RoleItem>>(res);
}

export async function changePassword(
  oldPassword: string,
  newPassword: string
): Promise<void> {
  const res = await customFetch("/api/auth/change-password", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ oldPassword, newPassword }),
  });
  return handleDirectResponse<void>(res);
}

export async function fetchPermissions(
  module?: string
): Promise<PermissionItem[]> {
  const query = module ? `?module=${encodeURIComponent(module)}` : "";
  const res = await customFetch(`/api/permissions${query}`, {
    cache: "no-store",
  });
  return handleDirectResponse<PermissionItem[]>(res);
}

export async function fetchRoleDetail(
  roleId: number
): Promise<RoleDetailItem> {
  const res = await customFetch(`/api/roles/${roleId}`, {
    cache: "no-store",
  });
  return handleDirectResponse<RoleDetailItem>(res);
}

export async function fetchRolePermissions(
  roleId: number
): Promise<PermissionItem[]> {
  const res = await customFetch(`/api/roles/${roleId}/permissions`, {
    cache: "no-store",
  });
  return handleDirectResponse<PermissionItem[]>(res);
}

export async function createRole(data: {
  name: string;
  description: string;
}): Promise<RoleItem> {
  const res = await customFetch("/api/roles", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleDirectResponse<RoleItem>(res);
}

export async function updateRole(
  id: number,
  data: { name: string; description: string }
): Promise<RoleItem> {
  const res = await customFetch(`/api/roles/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  return handleDirectResponse<RoleItem>(res);
}

export async function deleteRole(id: number): Promise<void> {
  const res = await customFetch(`/api/roles/${id}`, {
    method: "DELETE",
  });
  return handleDirectResponse<void>(res);
}

export async function replaceRolePermissions(
  roleId: number,
  permissionIds: number[]
): Promise<RoleItem> {
  const res = await customFetch(`/api/roles/${roleId}/permissions`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ permissionIds }),
  });
  return handleDirectResponse<RoleItem>(res);
}
