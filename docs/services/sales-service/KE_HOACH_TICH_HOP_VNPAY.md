# KẾ HOẠCH TRIỂN KHAI: TÍCH HỢP CỔNG THANH TOÁN VNPAY SANDBOX (SONG SONG VỚI VIETQR)

> **Dự án**: Smart-POS (Hệ thống Quản lý Nhà hàng, Gọi món QR & Điều phối Bếp KDS)  
> **Phân hệ liên quan**: `sales-service`, `gateway`, `init-scripts`, `docker-compose.prod.yml` & `frontend`  
> **Nguyên tắc thiết kế**: **Giữ nguyên VietQR động** tại quầy POS và **tích hợp thêm VNPay Sandbox** làm phương thức thanh toán tự động (hỗ trợ cả khách QR tự thanh toán online trên `/cart` lẫn thu ngân trên `/pos`).  
> **Ngày lập**: 27/11/2026  
> **Trạng thái**: Sẵn sàng triển khai (Ready for Implementation)

---

## 1. TỔNG QUAN KIẾN TRÚC & ĐIỂM KHÁC BIỆT KỸ THUẬT

### 1.1. Hai luồng trải nghiệm VNPay trong Smart-POS
1. **Luồng A — Khách hàng QR Ordering tự thanh toán (`/cart` $\rightarrow$ VNPay $\rightarrow$ `/payment/vnpay-return`)**:
   - Khách chọn món trên điện thoại, nhập voucher (nếu có).
   - Khách có 2 lựa chọn: *"Xác nhận gọi món (trả tại quầy)"* hoặc *"Thanh toán Online qua VNPay"*.
   - Nếu chọn VNPay: tạo đơn (`UNPAID` / `PENDING`) $\rightarrow$ gọi Backend sinh URL VNPay $\rightarrow$ redirect trình duyệt điện thoại sang trang VNPay Sandbox $\rightarrow$ khách thanh toán (thẻ ATM test / QR / Visa test) $\rightarrow$ VNPay chuyển về `/payment/vnpay-return` và gọi IPN để hoàn tất đơn, trừ kho BOM và bắn WebSocket lên KDS & POS.
2. **Luồng B — Thu ngân POS dùng tab VNPay (`PaymentQRModal.tsx`)**:
   - Giữ thu ngân ở lại màn hình `/pos` bằng cách **mở URL VNPay ở tab mới (`window.open`)** thay vì rời khỏi trang POS.
   - Modal POS hiển thị trạng thái *"Đang chờ xác nhận từ VNPay..."*, lắng nghe WebSocket `/topic/orders` sẵn có: ngay khi IPN hoặc trang Return hoàn tất giao dịch, POS tự đóng modal, giải phóng bàn và báo thành công.

### 1.2. Lưu ý sống còn về Hạ tầng AWS (`http://<IP_AWS>`) & Múi giờ
* **Timezone VNPay (`Asia/Ho_Chi_Minh`)**: Container Docker của `sales-service` mặc định có thể chạy múi giờ `UTC`. Khi tạo `vnp_CreateDate` và `vnp_ExpireDate` (định dạng `yyyyMMddHHmmss`), **bắt buộc dùng `ZoneId.of("Asia/Ho_Chi_Minh")` (GMT+7)**, nếu không VNPay sẽ báo lỗi quá hạn thanh toán (`ResponseCode = 15`).
* **Cơ chế kép IPN + Verify Return**:
  * **`GET /api/payments/vnpay/ipn`**: Server VNPay gọi trực tiếp vào server AWS (server-to-server) và nhận JSON `{ "RspCode": "00", "Message": "Confirm Success" }`. Đây là luồng chốt đơn chính thức theo chuẩn VNPay (đảm bảo đơn vẫn cập nhật dù khách tắt trình duyệt trước khi redirect).
  * **`GET /api/payments/vnpay/verify-return`**: Trang `/payment/vnpay-return` gọi về để đọc kết quả hiển thị. Nếu chạy trên môi trường `localhost` (VNPay không gọi được IPN) hoặc `http://<IP_AWS>` khi IPN chưa kịp tới, endpoint này **cũng kiểm tra chữ ký `vnp_SecureHash` + đối chiếu `vnp_Amount` + đảm bảo idempotency** để chốt đơn an toàn nếu `Payment` vẫn đang `UNPAID`.

---

## 2. DATABASE & MIGRATION ZERO-LOSS TRÊN AWS

### 2.1. Cập nhật Enum `PaymentMethod` & Gỡ/Cập nhật PostgreSQL `CHECK` Constraint
* Hiện tại, Hibernate `ddl-auto: update` trên PostgreSQL đã tự sinh constraint `orders_payment_method_check` (và `payments_payment_method_check`) chỉ cho phép 3 giá trị: `CASH`, `VIETQR`, `CREDIT_CARD`.
* Nếu chỉ sửa enum Java mà không cập nhật constraint trong Postgres đang chạy trên AWS, khi lưu đơn `VNPAY` sẽ bị lỗi **`ERROR: new row for relation "orders" violates check constraint "orders_payment_method_check"`**.

### 2.2. File Migration mới: `init-scripts/07-migration-vnpay.sql`
Thực hiện idempotent (an toàn cho `./update.sh` không mất dữ liệu):
```sql
\c pos_sales_db;

-- 1. Cập nhật Check Constraint cho orders.payment_method và payments.payment_method để nhận thêm VNPAY
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_payment_method_check";
ALTER TABLE "orders" ADD CONSTRAINT "orders_payment_method_check"
    CHECK (payment_method IS NULL OR payment_method IN ('CASH', 'VIETQR', 'CREDIT_CARD', 'VNPAY'));

ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_payment_method_check";
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_method_check"
    CHECK (payment_method IN ('CASH', 'VIETQR', 'CREDIT_CARD', 'VNPAY'));

-- 2. Index tra cứu nhanh giao dịch theo transaction_ref (vnp_TxnRef) khi IPN/Return gọi về
CREATE INDEX IF NOT EXISTS idx_payments_transaction_ref ON "payments"("transaction_ref");
```
*(Đồng thời bổ sung index `idx_payments_transaction_ref` vào [`init-scripts/01-init-all-databases.sql`](../../../init-scripts/01-init-all-databases.sql)).*

---

## 3. LỘ TRÌNH TRIỂN KHAI CHI TIẾT (4 GIAI ĐOẠN)

```mermaid
flowchart LR
    G1["Giai đoạn 1: Config VNPay, Crypto HMAC-SHA512 & DB Constraint"] --> G2["Giai đoạn 2: VnPayService, Create URL, IPN & Verify Return"]
    G2 --> G3["Giai đoạn 3: Gateway Public Whitelist & Docker Env"]
    G3 --> G4["Giai đoạn 4: Frontend /payment/vnpay-return, POS, Cart & Tests"]
```

---

### GIAI ĐOẠN 1: CẤU HÌNH VNPAY SANDBOX, ENUM & TIỆN ÍCH MÃ HÓA HMAC-SHA512

#### Bước 1.1: Đăng ký VNPay Sandbox & Khai báo cấu hình
1. Đăng ký tài khoản miễn phí tại `https://sandbox.vnpayment.vn/devreg/` để nhận:
   - `vnp_TmnCode` (Terminal ID)
   - `vnp_HashSecret` (Secret Key)
2. Thêm cấu hình vào [`backend/services/sales-service/src/main/resources/application.yml`](../../../backend/services/sales-service/src/main/resources/application.yml):
   ```yaml
   vnpay:
     tmn-code: ${VNPAY_TMN_CODE:}
     hash-secret: ${VNPAY_HASH_SECRET:}
     pay-url: ${VNPAY_PAY_URL:https://sandbox.vnpayment.vn/paymentv2/vpcpay.html}
     return-url: ${VNPAY_RETURN_URL:http://localhost:3000/payment/vnpay-return}
     version: 2.1.0
     command: pay
     order-type: other
     expire-minutes: 15
   ```
3. Thêm biến môi trường `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAY_URL`, `VNPAY_RETURN_URL` vào [`docker-compose.prod.yml`](../../../docker-compose.prod.yml) (mục `sales-service`) và [`.env.production.example`](../../../.env.production.example).

#### Bước 1.2: Cập nhật Enum & Repository
- Trong [`PaymentMethod.java`](../../../backend/services/sales-service/src/main/java/com/smartpos/sales_service/entity/PaymentMethod.java): thêm `VNPAY`.
- Trong [`PaymentRepository.java`](../../../backend/services/sales-service/src/main/java/com/smartpos/sales_service/repository/PaymentRepository.java): thêm `Optional<Payment> findByTransactionRef(String transactionRef);`.

#### Bước 1.3: Viết `VnPayCryptoUtil` & `VnPayProperties`
- Tạo `config/VnPayProperties.java` (`@ConfigurationProperties(prefix = "vnpay")`).
- Tạo `util/VnPayCryptoUtil.java`:
  - `hmacSHA512(String key, String data)`: dùng `Mac.getInstance("HmacSHA512")`, trả về chuỗi hex chữ thường.
  - `buildSignedQueryUrl(Map<String, String> params, String secretKey)`: sắp xếp key tăng dần theo bảng chữ cái (`TreeMap`), URLEncode key/value theo chuẩn `US_ASCII` (cả chuỗi `hashData` và `query` theo đúng spec VNPay 2.1.0), gắn `&vnp_SecureHash=...`.
  - `verifySignature(Map<String, String> allParams, String secretKey)`: loại bỏ `vnp_SecureHash` và `vnp_SecureHashType`, sắp xếp `TreeMap`, tính lại HMAC-SHA512 và so sánh an toàn (`MessageDigest.isEqual` dạng constant-time tránh timing attack).

---

### GIAI ĐOẠN 2: BACKEND `sales-service` — TẠO LINK THANH TOÁN, IPN & VERIFY RETURN

#### Bước 2.1: Tạo DTOs cho VNPay
- **`dto/request/CreateVnPayUrlRequest.java`**:
  - `Long orderId` *(optional — dùng khi đã có đơn trên POS hoặc đơn đang mở ở bàn)*
  - Hoặc thông tin tạo đơn mới nếu khách thanh toán trực tiếp từ `/cart` (`tableNumber`, `orderType`, `customerId`, `customerPhone`, `promotionCode`, `pointsToRedeem`, `items`...)
  - `String returnUrl` *(optional — chỉ chấp nhận nếu khớp allowlist host hoặc bắt đầu bằng `/` để chống Open Redirect)*
  - `String bankCode` *(optional: `VNPAYQR`, `VNBANK`, `INTCARD` — để trống cho phép chọn tại cổng VNPay)*
- **`dto/response/VnPayCreateResponse.java`**:
  - `paymentUrl`, `txnRef`, `orderId`, `orderCode`, `amount`
- **`dto/response/VnPayCallbackResponse.java`** (dùng cho `verify-return`):
  - `boolean success`, `String responseCode`, `String message`, `String txnRef`, `String bankCode`, `String transactionNo`, `OrderResponse order`

#### Bước 2.2: Xây dựng `VnPayService` & `VnPayServiceImpl`
1. **`createPaymentUrl(CreateVnPayUrlRequest request, HttpServletRequest httpRequest)` (`@Transactional`)**:
   - Kiểm tra cấu hình `tmnCode` và `hashSecret` phải tồn tại (nếu rỗng ném `BusinessException("Cổng thanh toán VNPay chưa được cấu hình trên máy chủ.")`).
   - Nếu `request.getOrderId() != null`: tìm `Order` hiện có, kiểm tra chưa `COMPLETED` / `CANCELLED`, cập nhật lại `customer`, `promotion`, `pointsToRedeem`, `totalAmount` (tái sử dụng helper trong `OrderServiceImpl` hoặc gọi method chuyên biệt) để đảm bảo giá cuối cùng chuẩn xác.
   - Nếu `request.getOrderId() == null`: tạo `Order` mới ở trạng thái `PENDING`, `PaymentStatus.UNPAID` (chưa trừ kho cho tới khi thanh toán thành công!).
   - Nếu `order.getTotalAmount().compareTo(BigDecimal.ZERO) <= 0`: không gửi qua VNPay (VNPay yêu cầu `amount >= 5.000đ` hoặc `> 0`, nên validate `totalAmount >= 5000` nếu dùng VNPay; nếu tổng bằng `0đ` do giảm hết bằng voucher/điểm thì báo thu ngân chốt đơn 0đ bằng tiền mặt).
   - Sinh `vnpTxnRef` duy nhất: `"VNP" + order.getId() + "T" + System.currentTimeMillis()`.
   - Lưu 1 bản ghi `Payment`:
     - `order`, `paymentMethod = PaymentMethod.VNPAY`, `amount = order.getTotalAmount()`, `status = PaymentStatus.UNPAID`, `transactionRef = vnpTxnRef`, `note = "Khởi tạo giao dịch VNPay"`.
   - Lấy IP client từ `X-Forwarded-For` (phần tử đầu tiên) / `X-Real-IP` / `request.getRemoteAddr()` (chuyển `0:0:0:0:0:0:0:1` sang `127.0.0.1`).
   - Build tham số VNPay 2.1.0 với múi giờ **`Asia/Ho_Chi_Minh`**:
     - `vnp_Version = "2.1.0"`, `vnp_Command = "pay"`, `vnp_TmnCode`, `vnp_Amount = totalAmount.multiply(100).toBigInteger().toString()`, `vnp_CurrCode = "VND"`, `vnp_TxnRef = vnpTxnRef`, `vnp_OrderInfo = "Thanh toan don hang " + order.getOrderCode()` (không dấu), `vnp_OrderType = "other"`, `vnp_Locale = "vn"`, `vnp_ReturnUrl`, `vnp_IpAddr`, `vnp_CreateDate`, `vnp_ExpireDate`.
   - Trả về `VnPayCreateResponse`.

2. **`processIpnCallback(Map<String, String> params)` (`@Transactional`)**:
   - B1: Xác thực `verifySignature(params, hashSecret)` $\rightarrow$ sai trả `RspCode = "97"`.
   - B2: Tìm `Payment` theo `vnp_TxnRef` $\rightarrow$ không có trả `RspCode = "01"`.
   - B3: Kiểm tra số tiền `Long.parseLong(vnp_Amount) == payment.getAmount().multiply(100).longValue()` $\rightarrow$ sai trả `RspCode = "04"`.
   - B4: Kiểm tra **Idempotency**: nếu `payment.getStatus() == PaymentStatus.PAID` hoặc `order.getStatus() == OrderStatus.COMPLETED` $\rightarrow$ trả `RspCode = "02"` (không làm gì thêm).
   - B5: Kiểm tra `vnp_ResponseCode` & `vnp_TransactionStatus`:
     - Nếu đều là `"00"`: gọi hàm hoàn tất giao dịch dùng chung `finalizePaidOrder(order, payment, params, "VNPAY_IPN")` (cập nhật `Payment` sang `PAID`, `paidAt = now()`, lưu `vnp_TransactionNo`/`vnp_BankCode`, chuyển `Order` sang `COMPLETED`, KDS -> `SERVED`, trừ kho BOM qua `InventoryClient`, cộng/trừ điểm Loyalty & Voucher, bắn WebSocket `/topic/orders`, `/topic/kds`, `/topic/tables/{tableNumber}`). Trả `RspCode = "00"`.
     - Nếu khác `"00"`: cập nhật `payment.setNote("VNPay thất bại/hủy - Code: " + responseCode)` (giữ `Order` ở `PENDING`/`UNPAID` để khách có thể thanh toán lại hoặc trả tiền mặt tại quầy). Trả `RspCode = "00"` (theo đúng quy chuẩn VNPay là merchant đã ghi nhận kết quả thất bại).

3. **`verifyReturnCallback(Map<String, String> params)` (`@Transactional`)**:
   - Kiểm tra chữ ký `verifySignature(params, hashSecret)`.
   - Tìm `Payment` theo `vnp_TxnRef` và kiểm tra số tiền khớp.
   - Nếu `vnp_ResponseCode == "00"` và `payment.getStatus() == PaymentStatus.UNPAID` (tức IPN chưa chạy tới, thường gặp khi test `localhost` hoặc HTTP IP): gọi luôn `finalizePaidOrder(order, payment, params, "VNPAY_RETURN")` một cách idempotent!
   - Nếu đã `PAID` rồi (IPN đã xử lý trước đó): chỉ trả về `OrderResponse` hiện tại.
   - Trả về `VnPayCallbackResponse` cho Frontend hiển thị.

> [!IMPORTANT]
> Tách helper `completeOrderAfterExternalPayment(...)` (hoặc tái sử dụng chung logic trừ kho BOM + Loyalty/Promotion từ `OrderServiceImpl`) để đảm bảo **không trùng lặp code** giữa luồng `checkoutOrder` thông thường và luồng `VNPay`.

#### Bước 2.3: Tạo `VnPayController`
- Endpoint base: `/api/payments/vnpay`:
  - `POST /api/payments/vnpay/create-url`: `@RequirePermissions(allowPublic = true)` *(hỗ trợ cả khách QR chưa đăng nhập ở `/cart` lẫn thu ngân POS; mọi tính toán giá/voucher đều đọc từ DB ở server)*.
  - `GET /api/payments/vnpay/ipn`: `@RequirePermissions(allowPublic = true)` *(VNPay server gọi vào — trả về trực tiếp JSON `Map.of("RspCode", ..., "Message", ...)` theo đúng chuẩn VNPay yêu cầu, không bọc `ApiResponse`)*.
  - `GET /api/payments/vnpay/verify-return`: `@RequirePermissions(allowPublic = true)` *(trả `ApiResponse<VnPayCallbackResponse>`)*.

---

### GIAI ĐOẠN 3: API GATEWAY & HẠ TẦNG

#### Bước 3.1: Mở Public Whitelist trên API Gateway
- Trong [`backend/gateway/src/main/java/com/smartpos/gateway/filter/JwtAuthenticationFilter.java`](../../../backend/gateway/src/main/java/com/smartpos/gateway/filter/JwtAuthenticationFilter.java), cập nhật `isPublicEndpoint`:
  - Cho phép `GET`:
    - `/api/payments/vnpay/ipn` và `/api/sales/payments/vnpay/ipn`
    - `/api/payments/vnpay/verify-return` và `/api/sales/payments/vnpay/verify-return`
  - Cho phép `POST`:
    - `/api/payments/vnpay/create-url` và `/api/sales/payments/vnpay/create-url`
- Route forwarding trong [`backend/gateway/src/main/resources/application.yml`](../../../backend/gateway/src/main/resources/application.yml) đã có sẵn `/api/payments/**` và `/api/sales/**` từ bước nâng cấp trước.

---

### GIAI ĐOẠN 4: FRONTEND, KIỂM THỬ & DEPLOY LÊN AWS

#### Bước 4.1: Types & API Client
- Trong [`frontend/src/lib/types/sales.ts`](../../../frontend/src/lib/types/sales.ts):
  - Thêm `"VNPAY"` vào `PaymentMethod`.
  - Thêm `CreateVnPayUrlRequest`, `VnPayCreateResponse`, `VnPayCallbackResponse`.
- Trong [`frontend/src/lib/api.ts`](../../../frontend/src/lib/api.ts):
  - Thêm `createVnPayPaymentUrl(data)` và `verifyVnPayReturn(queryString)`.

#### Bước 4.2: Tạo trang Return URL `/payment/vnpay-return`
- Tạo **`frontend/src/app/payment/vnpay-return/page.tsx`**:
  - Dùng `useSearchParams()` lấy toàn bộ query params trả về từ VNPay.
  - Gọi `verifyVnPayReturn(searchParams.toString())`.
  - Hiển thị giao diện rõ ràng:
    - **Thành công (`00`)**: Icon xanh, Mã đơn `#ORD-...`, Số tiền đã thanh toán, Mã giao dịch VNPay (`transactionNo`), Ngân hàng (`bankCode`), nút **"Xem thực đơn / Gọi thêm món"** (`/menu?table=...`) hoặc **"Về màn hình POS"** (`/pos`).
    - **Thất bại / Khách hủy**: Hiển thị mã lỗi & thông báo tiếng Việt thân thiện (vd: *"Khách hàng đã hủy giao dịch"*, *"Giao dịch không đủ số dư"*), kèm nút thử lại.

#### Bước 4.3: Tích hợp vào `PaymentQRModal.tsx` (Quầy POS) & `cart/page.tsx` (Khách QR)
1. **`PaymentQRModal.tsx` & `pos/page.tsx`**:
   - Bổ sung tab thứ 4: **VNPay** (bên cạnh Tiền mặt, VietQR, Thẻ).
   - Khi thu ngân bấm **"Mở cổng thanh toán VNPay"**:
     - Gọi callback tạo URL VNPay (lưu ý: nếu bàn chưa gửi bếp thì tạo đơn `PENDING` + `createVnPayUrl` trước, nếu đã gửi bếp và có thay đổi món thì `syncOrderItems` trước).
     - Mở tab mới `window.open(res.paymentUrl, "_blank", "noopener,noreferrer")`.
     - Modal chuyển sang trạng thái chờ *"Đang chờ hoàn tất trên VNPay..."*, đồng thời lắng nghe cập nhật từ `orders` (qua WebSocket `/topic/orders` đang chạy ở `pos/page.tsx`): khi đơn chuyển sang `COMPLETED`, POS tự đóng modal và hiện thông báo thành công!
2. **`frontend/src/app/cart/page.tsx` (Khách hàng QR Ordering)**:
   - Bổ sung nút **"Thanh toán Online qua VNPay"** bên cạnh nút *"Xác nhận gọi món (Trả tại quầy)"*.
   - Nếu bàn chưa có đơn: tạo đơn với voucher (nếu có) $\rightarrow$ gọi `createVnPayPaymentUrl` $\rightarrow$ `window.location.href = res.paymentUrl`.
   - Nếu bàn đã có đơn active: thêm món vào đơn $\rightarrow$ thanh toán toàn bộ đơn qua VNPay (hoặc thông báo rõ tổng tiền bàn hiện tại trước khi chuyển sang VNPay).
   - Chỉ gọi `clearCart()` khi chuyển hướng thành công hoặc tại `/payment/vnpay-return`.
3. **Hiển thị nhãn `VNPAY`**:
   - Cập nhật bộ lọc & badge màu xanh ngọc (`VNPAY`) trong `admin/orders/page.tsx`, `pos/page.tsx`, `OrderDetailModal.tsx`.

#### Bước 4.4: Kiểm thử (Unit, Integration & Frontend)
1. **Backend (`sales-service` & `gateway`)**:
   - `VnPayCryptoUtilTest`: kiểm tra ký `HMAC-SHA512` và verify signature (đúng key, sai key, bị sửa `vnp_Amount`).
   - `VnPayServiceImplTest`:
     - Test tạo URL đúng format, số tiền nhân 100, timezone `Asia/Ho_Chi_Minh`.
     - Test `processIpnCallback` trả đúng `RspCode`: `97` (sai chữ ký), `01` (không thấy `txnRef`), `04` (sai tiền), `02` (idempotent khi đã `PAID`), `00` (thành công $\rightarrow$ trừ kho + tích điểm + bắn WebSocket).
     - Test `processIpnCallback` với `vnp_ResponseCode = "24"` (khách hủy giao dịch) $\rightarrow$ đơn vẫn ở `PENDING`/`UNPAID`, không trừ kho.
   - `VnPayControllerIntegrationTest`: MockMvc kiểm tra `POST /api/payments/vnpay/create-url`, `GET /api/payments/vnpay/ipn`, `GET /api/payments/vnpay/verify-return`.
   - `JwtAuthenticationFilterTest` (Gateway): kiểm tra `/api/payments/vnpay/ipn` và `/api/sales/payments/vnpay/verify-return` đi qua được Gateway mà không cần Bearer JWT.
2. **Frontend**:
   - Chạy `npx tsc --noEmit` (0 lỗi) và `npm test`.
   - Bổ sung E2E test (Playwright route mock redirect VNPay về `/payment/vnpay-return` kèm `vnp_SecureHash` hợp lệ hoặc test nút tạo link VNPay).

#### Bước 4.5: Deploy lên AWS (`./update.sh`)
1. Cập nhật `.env` trên máy chủ AWS:
   ```env
   VNPAY_TMN_CODE=<MÃ_TMN_CODE_SANDBOX_CỦA_BẠN>
   VNPAY_HASH_SECRET=<CHUỖI_SECRET_SANDBOX_CỦA_BẠN>
   VNPAY_RETURN_URL=http://<IP_HOẶC_DOMAIN_AWS>/payment/vnpay-return
   ```
2. Đẩy code mới lên Git và chạy `./update.sh`.
3. Chạy file migration `07-migration-vnpay.sql` vào container Postgres đang chạy:
   ```bash
   docker exec -i smartpos-postgres-prod psql -U pos_admin -d pos_sales_db < init-scripts/07-migration-vnpay.sql
   ```
4. Cấu hình IPN URL trên cổng quản trị Merchant Sandbox của VNPay: `http://<IP_HOẶC_DOMAIN_AWS>/api/payments/vnpay/ipn` (nếu IPN Sandbox VNPay yêu cầu HTTPS thì cấu hình domain + SSL hoặc dùng cơ chế `verify-return` fallback đã xây dựng sẵn ở Bước 2.2).
5. Test bằng thẻ test chính thức của VNPay Sandbox (ví dụ Ngân hàng `NCB`, Số thẻ `9704198526191432198`, Tên `NGUYEN VAN A`, Ngày phát hành `07/15`, OTP `123456`).

---

## 4. DANH SÁCH TỆP TIN DỰ KIẾN TẠO MỚI & CHỈNH SỬA

| Phân hệ | Tạo mới (New) | Chỉnh sửa (Modify) |
| :--- | :--- | :--- |
| **Database & Deploy** | `init-scripts/07-migration-vnpay.sql` | `init-scripts/01-init-all-databases.sql`<br>`docker-compose.prod.yml`, `.env.production.example` |
| **Gateway** | — | `backend/gateway/src/main/java/com/smartpos/gateway/filter/JwtAuthenticationFilter.java` |
| **Sales Service** | `config/VnPayProperties.java`<br>`util/VnPayCryptoUtil.java`<br>`dto/request/CreateVnPayUrlRequest.java`<br>`dto/response/VnPayCreateResponse.java`, `VnPayCallbackResponse.java`<br>`service/VnPayService.java`, `service/impl/VnPayServiceImpl.java`<br>`controller/VnPayController.java` | `src/main/resources/application.yml`<br>`entity/PaymentMethod.java`<br>`repository/PaymentRepository.java`<br>`service/impl/OrderServiceImpl.java` (tách helper finalize order dùng chung) |
| **Frontend** | `frontend/src/app/payment/vnpay-return/page.tsx` | `frontend/src/lib/types/sales.ts`, `frontend/src/lib/api.ts`<br>`frontend/src/components/pos/PaymentQRModal.tsx`<br>`frontend/src/components/pos/OrderDetailModal.tsx`<br>`frontend/src/app/pos/page.tsx`, `frontend/src/app/cart/page.tsx`, `frontend/src/app/admin/orders/page.tsx` |
| **Tests** | `VnPayCryptoUtilTest.java`, `VnPayServiceImplTest.java`, `VnPayControllerIntegrationTest.java` | `JwtAuthenticationFilterTest.java` (gateway) |
