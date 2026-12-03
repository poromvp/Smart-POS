# Kế hoạch khắc phục lỗi vận hành & cải tiến luồng đặt món / KDS / Khuyến mãi

Tài liệu này tổng hợp các vấn đề đã kiểm tra trên hệ thống Smart-POS (`catalog-inventory-service`, `sales-service`, `frontend`) và kế hoạch triển khai chi tiết theo từng hạng mục.

---

## Tổng quan trạng thái

| STT | Hạng mục | Trạng thái | Mức độ ưu tiên |
| --- | --- | --- | --- |
| 0a | Lỗi HTTP 500 toàn bộ `catalog-inventory-service` (`allowedOrigins("*")` + `allowCredentials(true)`) | Đã sửa code (`WebMvcConfig.java`), chờ deploy | Khẩn cấp |
| 0b | Gỡ nút thanh toán VNPay ở bước khách hàng đặt món (`/cart`) | Đã sửa code (`cart/page.tsx`), chờ deploy | Đã xong |
| 1 | Lỗi lệch múi giờ +7 tiếng trên KDS & kiểm tra hạn khuyến mãi (`UTC` vs `UTC+7`) | Cần xử lý | Cao |
| 2 | Khóa sản phẩm hết hàng (theo tồn kho nguyên liệu BOM) ở trang khách đặt món (`/menu`) | Cần xử lý | Cao |
| 3 | Thêm tiếng chuông thông báo trên KDS khi có đơn/món mới từ khách hàng | Cần xử lý | Trung bình |
| 4 | Sửa lỗi mất mã khuyến mãi khi khách gọi thêm món vào bàn đang có đơn (`/cart`) | Cần xử lý | Trung bình |

---

## Chi tiết kế hoạch triển khai

### Hạng mục 1: Đồng bộ múi giờ `Asia/Ho_Chi_Minh` (`UTC+7`) cho KDS & Khuyến mãi

**Nguyên nhân hiện tại:**
- Container Docker (`eclipse-temurin:21-jre-alpine`) chạy mặc định theo **UTC**, và `application.yml` đặt `hibernate.jdbc.time_zone: UTC`.
- `Order.createdAt` và `OrderItem.createdAt` dùng `LocalDateTime.now()` (UTC) và serialize ra JSON không kèm hậu tố `Z` (ví dụ `2026-12-03T09:22:00`).
- `KitchenTaskCard.tsx` tính thời gian chờ bằng `currentTime - new Date(task.startTime).getTime()`. Trình duyệt ở Việt Nam hiểu chuỗi không có `Z` là giờ local (`UTC+7`), gây lệch **+7 giờ (~420 phút)** và nhảy trạng thái *"Quá thời gian"* ngay lập tức.
- Tương tự, `PromotionServiceImpl.applyPromotion` và `OrderServiceImpl.applyPromotionIfPresent` so sánh `startDate` / `endDate` bằng `LocalDateTime.now()` theo UTC.

**Phạm vi chỉnh sửa:**
1. **`docker-compose.prod.yml`**:
   - Thêm biến môi trường `TZ: Asia/Ho_Chi_Minh` cho `auth-service`, `catalog-inventory-service`, `sales-service`.
2. **`backend/services/sales-service/src/main/resources/application.yml`** (và `catalog-inventory-service` nếu cần):
   - Đổi `spring.jpa.properties.hibernate.jdbc.time_zone` sang `Asia/Ho_Chi_Minh` (hoặc cấu hình Jackson `spring.jackson.time-zone: Asia/Ho_Chi_Minh`) để JVM, JDBC và JSON thống nhất cùng múi giờ Việt Nam.
3. **`frontend/src/components/kds/KitchenTaskCard.tsx`**:
   - Đảm bảo parse `task.startTime` an toàn (chặn trường hợp timestamp âm hoặc không hợp lệ) và hiển thị đúng bộ đếm `MM:SS`.

**Kiểm thử:**
- Tạo đơn mới qua `/menu` → `/cart`, mở `/kds` kiểm tra bộ đếm bắt đầu từ `00:00` (trạng thái *"Mới nhận"*).
- Tạo mã khuyến mãi có hiệu lực trong khung giờ hiện tại theo giờ Việt Nam và thử áp dụng ở `/cart` và `/pos`.

---

### Hạng mục 2: Khóa sản phẩm hết hàng (theo BOM & tồn kho nguyên liệu) trên `/menu`

**Nguyên nhân hiện tại:**
- `ProductServiceImpl.getMenu()` chỉ lọc `p.isActive = true` (bật/tắt thủ công) mà chưa kiểm tra tồn kho nguyên liệu (`ingredients.current_stock`) theo định lượng BOM (`recipes`).
- `ProductDetailResponse` chưa có trường trạng thái tồn kho (`inStock`), nên `/menu` (`MenuItem.tsx`) vẫn cho khách bấm `+` thêm món vào giỏ kể cả khi nguyên liệu đã hết.

**Phạm vi chỉnh sửa:**
1. **Backend (`catalog-inventory-service`)**:
   - `ProductDetailResponse.java` (và `ProductVariantResponse.java` nếu món có biến thể size): thêm trường `Boolean inStock` (mặc định `true`).
   - `ProductServiceImpl.getMenu()`:
     - Truy vấn danh sách `Recipe` của các món đang bán kèm `Ingredient`.
     - Với mỗi món (hoặc biến thể size): nếu có công thức BOM mà bất kỳ nguyên liệu nào không active hoặc `current_stock < quantity_needed` (hoặc `<= 0`) → đánh dấu `inStock = false`. Nếu món chưa cấu hình BOM thì giữ `inStock = true`.
2. **Frontend**:
   - `frontend/src/lib/types/menu.ts`: bổ sung `inStock?: boolean` vào `ProductDetailResponse` (và `ProductVariantResponse`).
   - `frontend/src/components/customer/MenuItem.tsx` & `frontend/src/app/menu/page.tsx`:
     - Khi `item.inStock === false`: hiển thị badge **"Hết hàng"**, làm mờ thẻ món ăn (`opacity-60`), vô hiệu hóa nút `+` và không mở `ModifierModal` khi bấm vào.

**Kiểm thử:**
- Điều chỉnh tồn kho một nguyên liệu về `0` trong `/admin/inventory` → tải lại `/menu` xác nhận món dùng nguyên liệu đó hiển thị *"Hết hàng"* và bị khóa nút thêm.
- Nhập lại kho cho nguyên liệu đó → tải lại `/menu` xác nhận món mở bán lại bình thường.

---

### Hạng mục 3: Thêm tiếng chuông thông báo trên KDS khi có đơn/món mới

**Nguyên nhân hiện tại:**
- `kds/page.tsx` đã subscribe WebSocket `/topic/kds` để tự động reload danh sách món, nhưng chưa có cơ chế phát âm thanh thông báo cho nhân viên bếp.

**Phạm vi chỉnh sửa:**
1. **`frontend/src/app/kds/page.tsx`**:
   - Tạo helper phát tiếng chuông bằng **Web Audio API** (`AudioContext`, không phụ thuộc file `.mp3` ngoài nên không bị lỗi thiếu asset).
   - Thêm nút bật/tắt âm thanh chuông trên thanh header của KDS (mặc định bật) + listener kích hoạt `AudioContext` ở lần tương tác đầu tiên để tuân thủ chính sách autoplay của trình duyệt.
   - Dùng `useRef<Set<string>>` lưu danh sách `task.id` đã biết (bỏ qua lần tải dữ liệu đầu tiên khi mới mở trang): mỗi khi `loadKitchenTasks()` nhận được `task.id` mới chưa từng thấy → phát tiếng chuông + hiển thị toast thông báo có món mới.

**Kiểm thử:**
- Mở `/kds`, bấm vào trang (hoặc bật nút chuông), sau đó đặt một đơn mới từ `/menu` → `/cart`.
- Xác nhận KDS tự cập nhật món mới qua WebSocket và phát tiếng chuông ngay lập tức.

---

### Hạng mục 4: Sửa lỗi mất mã khuyến mãi khi khách gọi thêm món vào bàn đang có đơn

**Nguyên nhân hiện tại:**
- Trong `frontend/src/app/cart/page.tsx`, khi bàn đã có đơn chưa thanh toán, khách bấm xác nhận sẽ gọi `addItemsToOrder(activeOrder.id, items)`. API `addItemsToOrder` hiện không nhận `promotionCode`, dẫn đến mã khách nhập ở `/cart` bị bỏ qua.

**Phạm vi chỉnh sửa:**
1. **Backend (`sales-service`)**:
   - Kiểm tra `AddOrderItemsRequest` (hoặc payload của `POST /api/orders/{id}/items`): bổ sung trường tùy chọn `promotionCode`.
   - Trong `OrderServiceImpl.addItemsToOrder`: nếu có truyền `promotionCode` (hoặc đơn đã có `promotion` từ trước), gọi `applyPromotionIfPresent` tính lại `discountAmount` và `totalAmount` theo tổng `subtotal` mới của đơn.
2. **Frontend**:
   - `frontend/src/lib/api.ts` & `frontend/src/app/cart/page.tsx`: truyền `appliedPromo?.code` khi gọi `addItemsToOrder`.

**Kiểm thử:**
- Tạo đơn lần 1 cho Bàn 01 (không mã), sau đó từ `/menu?table=01` thêm món lần 2 và nhập mã khuyến mãi ở `/cart` → kiểm tra trong `/pos` và `/admin/orders` thấy đơn đã được gắn mã và trừ tiền giảm giá đúng theo tổng đơn mới.

---

## Thứ tự thực hiện & Deploy đề xuất

1. **Bước 1 (Backend)**: Thực hiện Hạng mục 1 (Timezone `Asia/Ho_Chi_Minh`), Hạng mục 2 (`inStock` cho `/api/products/menu`), và Hạng mục 4 (`promotionCode` cho `addItemsToOrder`). Chạy unit/integration tests của `catalog-inventory-service` và `sales-service`.
2. **Bước 2 (Frontend)**: Thực hiện Hạng mục 1 (KDS timer), Hạng mục 2 (khóa món hết hàng trên `/menu`), Hạng mục 3 (tiếng chuông KDS), và Hạng mục 4 (truyền `promotionCode` khi gọi thêm món). Chạy `npx tsc --noEmit` và `npm test` (nếu có).
3. **Bước 3 (Deploy lên `3.24.19.157`)**:
   - Push code lên nhánh `main` (hoặc `git pull` trên server) và rebuild lại toàn bộ các service bị ảnh hưởng:
     ```bash
     cd ~/Smart-POS
     git pull
     docker compose -f docker-compose.prod.yml up -d --build catalog-inventory-service sales-service frontend
     ```
