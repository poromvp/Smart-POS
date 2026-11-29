# Kế Hoạch Khắc Phục Lỗi Frontend — SmartPOS (Đã Chốt Phương Án)

Tài liệu này tổng hợp toàn bộ các lỗi đã phát hiện qua rà soát mã nguồn `frontend/src` (kèm kết quả kiểm tra `npm test` 48/48 pass, `npx tsc --noEmit` 0 lỗi, `npm run lint` 15 errors + 3 warnings) và đã cập nhật theo quyết định thiết kế đã chốt:
1. **Đăng xuất** đặt ở **Header** (`TopHeader`); **các tab chức năng** đặt ở **Sidebar** (`AdminSidebar` / `WorkspaceSidebar`).
2. **Xóa hoàn toàn** các chức năng mô phỏng, hàm API mô phỏng (`deductInventory`) và file mock cũ (`src/lib/auth.ts`).

---

## Tổng quan mức độ ưu tiên

| Nhóm | Mức độ | Mô tả ngắn | Tệp ảnh hưởng chính |
| :--- | :--- | :--- | :--- |
| **1. CSS Cascade & Màu chữ** | Nghiêm trọng | Rule CSS unlayered đè Tailwind v4 làm chữ `<Link>` mất màu (`text-white` thành đen) và `<button>` mất cỡ/độ đậm chữ | `frontend/src/app/globals.css` |
| **2. Phân tách Header & Sidebar** | Cao | Giữ `Đăng xuất` ở `TopHeader`; chuyển/giữ các tab chức năng ở `Sidebar`, xóa nút/tab trùng lặp | `TopHeader.tsx`, `AdminSidebar.tsx`, `WorkspaceSidebar.tsx`, `pos/page.tsx`, `kds/page.tsx`, `admin/layout.tsx` |
| **3. Xóa chức năng mô phỏng & dữ liệu giả** | Cao | Xóa UI + API mô phỏng trừ kho, nút tạo đơn thử nghiệm KDS, nhãn `(Phase 4)`, `src/lib/auth.ts`, fallback giả ở Dashboard & `staffId: 1` | `admin/inventory/page.tsx`, `kds/page.tsx`, `api.ts`, `inventory.ts`, `auth.ts`, `admin/page.tsx`, `PurchaseOrderModal.tsx` |
| **4. Lỗi ESLint (React 19) & UX phụ** | Trung bình | 15 ESLint errors + 3 warnings, lỗi lọc/phân trang ở trang Hóa đơn, shortcut BOM và nút mở QR | Nhiều trang trong `frontend/src/app/` và `frontend/src/components/` |

---

## Chi tiết từng bước khắc phục

### Bước 1: Sửa lỗi CSS Cascade & màu chữ bị trùng nền nút

- **Tệp**: `frontend/src/app/globals.css` (dòng 40–74)
- **Nguyên nhân**: Tailwind v4 (`@import "tailwindcss";`) đặt utility classes vào `@layer utilities`. Các rule unlayered (`a { color: inherit; }`, `button, input, textarea, select { font: inherit; }`, `html, body { margin: 0; padding: 0; }`, `* { box-sizing: border-box; }`) ghi đè lên `@layer utilities`:
  - `a { color: inherit; }` làm mọi `<Link>` có `text-white` (như nút `"Lập đơn nhập kho ngay"` trên nền `bg-slate-900` ở `frontend/src/app/admin/inventory/page.tsx` dòng 639–646, item active trong Sidebar, logo `SmartPOS` ở `TopHeader`, nút `Mở thực đơn gọi món` ở `frontend/src/app/order-taking/page.tsx` dòng 34–40) bị đổi sang màu chữ `#292524`.
  - `button, input, textarea, select { font: inherit; }` ghi đè `text-xs`, `font-bold`, `font-mono` trên nút và ô nhập.
- **Thao tác**:
  1. Bọc toàn bộ reset/base rules từ dòng 40 đến 74 vào `@layer base { ... }`.
  2. Rà soát trực quan tất cả `<Link>` và `<button>` có nền tối (`bg-slate-900`, `bg-orange-600`, `bg-[#b42318]`) để xác nhận độ tương phản chữ trắng rõ ràng.

---

### Bước 2: Phân tách rõ trách nhiệm Header và Sidebar (Theo phương án đã chốt)

**Nguyên tắc cố định**:
- **Header (`TopHeader`)**: Giữ nhận diện thương hiệu/tiêu đề trang, link về `Cổng phân hệ`, nút `Đồng bộ` + trạng thái hệ thống (nếu có), thông tin chi nhánh/người dùng, nút `Đổi MK` và nút **`Đăng xuất`**.
- **Sidebar (`AdminSidebar` / `WorkspaceSidebar`)**: Chứa **toàn bộ các tab/chức năng điều hướng** của phân hệ. Không đặt nút `Đăng xuất` và các link điều hướng chung trùng lặp với Header.

**Thao tác cụ thể theo từng tệp**:
1. `frontend/src/components/layout/AdminSidebar.tsx` (dòng 154–163):
   - Xóa khối nút `Đăng xuất` ở chân sidebar (`handleLogout`, `useRouter`, `useAuth`, `LogOut` không còn dùng trong file này).
   - Điều chỉnh chiều cao/cuộn thành `sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto` (hoặc đồng bộ với shell `h-dvh` của `frontend/src/app/admin/layout.tsx` dòng 35–46) để sidebar không bị trôi khi cuộn trang dài, đồng thời bổ sung khả năng thu gọn/responsive trên màn hình nhỏ.
2. `frontend/src/components/layout/WorkspaceSidebar.tsx`:
   - Xóa khối nút `Đăng xuất` ở chân sidebar (dòng 203–215) cùng `handleLogout`, `useRouter`, `logout`, `LogOut`.
   - Trong `defaultNavItems` (dòng 32–59): Gỡ mục `{ label: "Cổng phân hệ", href: "/" }` vì `TopHeader` đã có logo & nút `Cổng phân hệ` (`showPortalLink={true}`).
3. `frontend/src/app/pos/page.tsx` (dòng 839–905):
   - **Gỡ bỏ** cụm nút chuyển tab `Sơ đồ bàn` | `Lịch sử hóa đơn` (dòng 846–879) khỏi `TopHeader` `rightContent` (chỉ giữ nút `Đồng bộ` và `StatusBadge`).
   - **Giữ nguyên** các tab chức năng (`Sơ đồ bàn (POS)`, `Lịch sử hóa đơn`, `Màn hình bếp (KDS)`, `Thực đơn món (QR)`) trong `posSidebarItems` của `WorkspaceSidebar` (dòng 800–835). Có thể đặt `defaultCollapsed={false}` trên màn hình desktop nếu muốn người dùng nhìn thấy ngay tên tab chức năng ở sidebar.
4. `frontend/src/app/kds/page.tsx` (dòng 258–355):
   - **Gỡ bỏ** cụm nút chuyển tab `Điều phối món` | `Kho nguyên liệu` (dòng 300–330) khỏi `TopHeader` `rightContent` (chỉ giữ nút `Đồng bộ` và `StatusBadge`).
   - **Giữ** các tab chức năng (`Điều phối món`, `Kho nguyên liệu`, `Thu ngân (POS)`) trong `kdsSidebarItems` của `WorkspaceSidebar` (dòng 258–290).
   - Xử lý trùng lặp nút in tem HSD: giữ `In tem HSD` ở một nơi duy nhất (trong `kdsSidebarItems` hoặc ở thanh công cụ trạm bếp dòng 445–452, bỏ bản lặp còn lại).

---

### Bước 3: Xóa bỏ hoàn toàn chức năng mô phỏng & dữ liệu giả

1. **Xóa mô phỏng trừ kho ở `frontend/src/app/admin/inventory/page.tsx`**:
   - Xóa nút `"Mô phỏng trừ kho"` (dòng 325–336).
   - Xóa các state `isDeductOpen`, `testOrderCode`, `testProductId`, `testQty`, `deductLoading`, `deductResult` (dòng 79–87) và hàm `handleRunDeductSimulation` (dòng 183–230).
   - Xóa Modal `"Mô Phỏng Trừ Kho Tự Động (BOM)"` (dòng 969–1053).
   - Gỡ import `Play` và `deductInventory`.
   - Đổi tên tab `"Cảnh Báo Thiếu Hụt (Phase 4)"` (dòng 405) thành `"Cảnh Báo Thiếu Hụt"`.
2. **Xóa API & DTO mô phỏng trừ kho không còn dùng**:
   - `frontend/src/lib/api.ts` (dòng 333–344): Xóa hàm `deductInventory` và comment `GIAI ĐOẠN 2.3`, cùng import `DeductInventoryRequest`, `DeductInventoryResponse` (dòng 24–25).
   - `frontend/src/lib/types/inventory.ts` (dòng 75–100): Xóa `DeductItemRequest`, `DeductInventoryRequest`, `IngredientDeduction`, `DeductInventoryResponse`.
3. **Xóa nút tạo đơn thử nghiệm ở `frontend/src/app/kds/page.tsx`**:
   - Xóa hàm `handleSimulateNewOrder` (dòng 181–237).
   - Xóa nút `"Tạo đơn thử nghiệm (DB)"` (dòng 436–443).
   - Gỡ import `createOrder` và `PlusCircle`.
4. **Xóa file mock auth cũ `frontend/src/lib/auth.ts`**:
   - Xóa toàn bộ file (đã xác minh không có file nào trong `src/` hay `tests/` còn import `@/lib/auth`).
5. **Xóa dữ liệu fallback giả ở `frontend/src/app/admin/page.tsx`**:
   - Dòng 105: Thay `"08:30 phút"` (khi `ordersWithDuration.length === 0`) bằng `"Chưa có"`.
   - Dòng 146: Thay `peakHour` mặc định `"12h"` khi doanh thu = 0 bằng `"Chưa có"`.
   - Dòng 173–179: Xóa mảng món giả (`"Phở bò đặc biệt"`, `"Cơm tấm sườn bì"`, `"Trà đào cam sả"`), trả về `[]` và render empty state `"Chưa có dữ liệu món bán chạy"` trong danh sách.
6. **Gỡ hardcode `staffId: 1` trong `frontend/src/components/admin/PurchaseOrderModal.tsx` (dòng 186)**:
   - Lấy `currentUser` từ `useAuth()` và truyền `staffId: currentUser?.id ?? 1`.

---

### Bước 4: Khắc phục 18 vấn đề ESLint & các lỗi logic/UX khác

1. **Sửa 15 ESLint errors & 3 warnings**:
   - `react-hooks/set-state-in-effect` (12 errors) tại:
     - `frontend/src/app/admin/customers/page.tsx:64`
     - `frontend/src/app/admin/orders/page.tsx:92`
     - `frontend/src/app/admin/page.tsx:55`
     - `frontend/src/app/admin/promotions/page.tsx:68`
     - `frontend/src/app/admin/settings/page.tsx:69`
     - `frontend/src/app/kds/page.tsx:128`
     - `frontend/src/app/payment/vnpay-return/page.tsx:38`
     - `frontend/src/app/pos/page.tsx:271` và `329`
     - `frontend/src/components/kds/KitchenInventoryView.tsx:54`
     - `frontend/src/components/pos/PaymentQRModal.tsx:85` và `92`
     - *Hướng sửa*: Dùng async function cục bộ bên trong `useEffect` (chỉ gọi `setState` bất đồng bộ sau `await`/`.then`, không gọi `setState` đồng bộ trực tiếp trong thân `useEffect`), và với `PaymentQRModal` dùng prop `key` hoặc state khởi tạo lại khi mở modal thay vì `setState` đồng bộ trong `useEffect`.
   - `react-hooks/purity` (1 error) tại `frontend/src/app/admin/promotions/page.tsx:44`: Dùng lazy initializer `useState(() => createDefaultFormData())` thay vì gọi `Date.now()` trực tiếp khi render.
   - `react/no-unescaped-entities` (2 errors) tại `frontend/src/app/admin/promotions/page.tsx:301`: Escape `"` thành `&quot;`.
   - `react-hooks/exhaustive-deps` (3 warnings) tại `admin/customers/page.tsx:65`, `admin/page.tsx:56`, `admin/promotions/page.tsx:69`.
2. **Sửa lỗi lọc & phân trang tại `frontend/src/app/admin/orders/page.tsx` (dòng 65–155)**:
   - Reset `setPage(0)` mỗi khi thay đổi `searchQuery`, `statusFilter`, `periodFilter` hoặc `paymentFilter` để tránh rơi vào trang trống.
   - Tránh lọc chéo client-side đè lên dữ liệu phân trang server-side gây sai lệch số đếm giữa `"Tìm thấy X hóa đơn"` và `"Tổng số Y đơn hàng"`.
3. **Sửa shortcut BOM & nút mở trang gọi món QR**:
   - `frontend/src/app/admin/products/page.tsx` (dòng 390–397): Truyền `/admin/menu-bom?productId=${p.id}` và đọc `productId` từ `useSearchParams` ở `frontend/src/app/admin/menu-bom/page.tsx`.
   - `frontend/src/app/admin/tables/page.tsx` (dòng 192–200): Disable nút `"Mở trang gọi món"` khi `guestMenuUrl` rỗng.

---

## Tiêu chí nghiệm thu sau khi triển khai

1. `npm test` (tại `frontend/`): toàn bộ unit test pass.
2. `npx tsc --noEmit`: 0 lỗi TypeScript.
3. `npm run lint`: **0 errors, 0 warnings**.
4. `npm run build`: build production Next.js thành công.
5. Kiểm tra giao diện thực tế:
   - Nút `"Lập đơn nhập kho ngay"` và mọi `<Link>`/`<button>` hiển thị đúng màu chữ, cỡ chữ, không trùng màu nền.
   - `TopHeader` giữ `Đăng xuất` + thông tin tài khoản; `Sidebar` giữ các tab chức năng của từng phân hệ, không bị trùng lặp giữa 2 thanh.
   - Không còn nút/modal `"Mô phỏng trừ kho"`, `"Tạo đơn thử nghiệm (DB)"`, nhãn `(Phase 4)`, `src/lib/auth.ts`, hay số liệu giả ở Dashboard.

---

## Phần Bổ Sung (Đợt 2 — Đã Chốt Hướng A, Tinh Gọn Cổng Phân Hệ & Cập Nhật Test)

Các hạng mục bổ sung dưới đây đã được thống nhất sau vòng review thứ nhất:
1. **Sidebar phân hệ đi theo Hướng A**: Sidebar của từng phân hệ chỉ chứa **chức năng nội bộ** của phân hệ đó; việc chuyển đổi giữa các phân hệ thực hiện qua **Cổng phân hệ** trên `TopHeader`.
2. **Giữ phân hệ `Phục vụ Gọi món` (`/order-taking`)**; **ẩn thẻ `Thực đơn Khách hàng` (`/menu`)** khỏi Cổng phân hệ (`/`).
3. **Đồng bộ & sửa các test bị ảnh hưởng** (đặc biệt là Playwright E2E Page Object đã phát hiện bị lệch selector sau Đợt 1).

### Bước 5: Tách bạch Sidebar theo Hướng A

1. **`frontend/src/app/pos/page.tsx` (dòng 806–841)**:
   - Trong `posSidebarItems`, chỉ giữ 2 tab nội bộ của Thu ngân:
     - `Sơ đồ bàn (POS)`
     - `Lịch sử hóa đơn`
   - **Gỡ bỏ** 2 link trỏ sang phân hệ khác: `Màn hình bếp (KDS)` (`/kds`) và `Thực đơn món (QR)` (`/menu`) (cùng các import icon `ChefHat`, `UtensilsCrossed` nếu không còn dùng).
2. **`frontend/src/app/kds/page.tsx` (dòng 205–231)**:
   - Trong `kdsSidebarItems`, chỉ giữ 2 tab nội bộ của Bếp:
     - `Điều phối món`
     - `Kho nguyên liệu`
   - **Gỡ bỏ** link trỏ sang phân hệ khác: `Thu ngân (POS)` (`/pos`) (cùng import `MonitorSmartphone` và kiểm tra `hasPermission` nếu không còn dùng).
3. **`frontend/src/app/order-taking/page.tsx` & `frontend/src/components/layout/WorkspaceSidebar.tsx`**:
   - Hiện tại `order-taking/page.tsx` đang dùng `<WorkspaceSidebar defaultCollapsed={true} title="Phục vụ" />` **không truyền `items`**, nên `WorkspaceSidebar` rơi về `defaultNavItems` (chứa link nhảy sang `POS`, `KDS`, `Quản trị`, `Thực đơn`).
   - Cần truyền prop `items` riêng cho `/order-taking` (chỉ gồm các chức năng nội bộ của Phục vụ) để đồng bộ triệt để theo Hướng A, không hiện chéo phân hệ khác trong sidebar.

### Bước 6: Tinh chỉnh Cổng phân hệ (`/`), giữ Phục vụ & ẩn Menu công khai

1. **`frontend/src/app/page.tsx` (dòng 66–130)**:
   - **Ẩn/gỡ thẻ `Thực đơn Khách hàng` (`/menu`, `PUBLIC MENU`)** khỏi mảng `cards` trên Cổng phân hệ `/`.
   - Lưu ý: Route `/menu` và `/cart` vẫn giữ nguyên hoạt động cho khách quét mã QR tại bàn (`/menu?table=X`), xem từ `/admin/tables`, và link `"Xem thực đơn dành cho khách"` ở màn hình `/login`.
   - **Giữ nguyên thẻ `Phục vụ Gọi món` (`/order-taking`)** trên Cổng phân hệ theo quyền `ORDER_TAKING_ACCESS`.
   - *(Đề xuất cải thiện kèm theo cho `/order-taking`)*: Có thể bổ sung danh sách chọn nhanh Bàn 1..20 ngay trên `frontend/src/app/order-taking/page.tsx` để nhân viên phục vụ mở thẳng `/menu?table=X` đặt món giúp khách (vẫn giữ heading `"Phục vụ & Ghi nhận đơn"` và link `"Mở thực đơn gọi món"` để tương thích E2E test hiện có).

### Bước 7: Rà soát & Cập nhật Bộ Test (Unit Tests + E2E Tests)

Qua rà soát toàn bộ `frontend/tests/` (48 unit tests) và `e2e/` (6 Playwright suites), phát hiện các điểm cần xử lý sau:

1. **Lỗi E2E cần sửa ngay — `e2e/pages/KdsPage.ts` (dòng 15–18)**:
   - **Vấn đề**: Hàm `switchMainView(view: "tasks" | "inventory")` đang dùng `this.page.locator("header").getByRole("button", { name: new RegExp(label) }).click()`. Sau khi chuyển tab `"Điều phối món"` và `"Kho nguyên liệu"` từ `TopHeader` sang `WorkspaceSidebar` ở Đợt 1, selector `locator("header")` sẽ **không tìm thấy nút** và làm fail test `E2E` tại `e2e/tests/04-inventory-bom-purchasing.spec.ts:209`.
   - **Cách sửa**: Đổi selector từ `this.page.locator("header")` sang `this.page.locator("aside")` (vì `kds/page.tsx` đã đặt `WorkspaceSidebar` với `defaultCollapsed={false}`).
2. **Củng cố selector E2E cho POS — `e2e/tests/03-core-qr-kds-pos-bom.spec.ts` (dòng 125)**:
   - Hiện đang dùng `cashierPage.getByRole("button", { name: /Lịch sử hóa đơn/ }).first().click()`. Nên đưa thành method trong `e2e/pages/PosPage.ts` dùng `this.page.locator("aside").getByRole("button", { name: /Lịch sử hóa đơn/ })` để gắn chặt với Sidebar.
3. **Kiểm tra tác động tới các E2E test về Portal & Waiter**:
   - `e2e/tests/01-auth-rbac.spec.ts` (dòng 11–46, 82, 150–152):
     - Kiểm tra `waiter` và `parttime` đăng nhập vào `/order-taking` -> **vẫn pass** khi giữ `/order-taking`.
     - Kiểm tra `PortalPage` của role đa phân hệ chỉ check `Quầy Thu ngân (POS)`, `Điều phối Bếp (KDS)`, `Quản trị hệ thống` -> **vẫn pass** khi ẩn `Thực đơn Khách hàng`. Nên **bổ sung thêm assertion** `await expect(userPage.getByRole("heading", { name: "Thực đơn Khách hàng" })).toHaveCount(0)` và kiểm tra sidebar POS/KDS không hiển thị link chuyển chéo phân hệ.
   - `e2e/tests/05-admin-management.spec.ts` (dòng 259–267):
     - Kiểm tra `waiter` vào `/order-taking`, thấy heading `"Phục vụ & Ghi nhận đơn"` và bấm link `"Mở thực đơn gọi món"` sang `/menu` -> **vẫn pass** khi giữ chức năng Phục vụ.
   - `e2e/tests/02-qr-ordering.spec.ts`: Truy cập trực tiếp `/menu?table=...` (luồng QR khách) -> **không bị ảnh hưởng** khi ẩn thẻ `/menu` khỏi Cổng phân hệ `/`.
4. **Kiểm tra Frontend Unit Tests (`frontend/tests/`)**:
   - Toàn bộ 48 test hiện tại (`auth-routing.test.ts`, `role-gate-logic.test.ts`, v.v.) không phụ thuộc thẻ `/menu` trên `/` hay link chéo trong Sidebar -> tiếp tục giữ xanh 48/48.
   - Khuyến nghị thêm unit test hoặc helper test cho `WorkspaceSidebar` / `Portal` config (đảm bảo `posSidebarItems` và `kdsSidebarItems` không chứa link phân hệ ngoài, và danh sách thẻ Portal không còn `menu`).

### Tiêu chí nghiệm thu Đợt 2
1. `frontend/`: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` đều pass sạch (0 errors, 0 warnings).
2. `e2e/`: Cập nhật `KdsPage.ts` (`locator("aside")`), `PosPage.ts`, `01-auth-rbac.spec.ts`, và chạy lại bộ Playwright E2E (tối thiểu `01-auth-rbac`, `03-core-qr-kds-pos-bom`, `04-inventory-bom-purchasing`, `05-admin-management`) đạt pass toàn bộ khi có môi trường backend chạy.
