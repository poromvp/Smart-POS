# HƯỚNG DẪN CẤU HÌNH TỰ ĐỘNG DEPLOY TỪ GITHUB LÊN AWS (CI/CD)
*(Dành cho thành viên giữ máy chủ AWS EC2)*

Sau khi hoàn tất 3 bước ngắn gọn dưới đây, mỗi khi nhóm push/merge code lên nhánh chính và vượt qua kiểm thử trên GitHub, hệ thống sẽ **tự động cập nhật lên AWS** mà bạn không cần SSH vào gõ lệnh thủ công nữa.

---

## Bước 1: Mở cổng SSH (Port 22) trên AWS
GitHub Actions chạy từ máy chủ đám mây với IP ngẫu nhiên, nên cần mở cổng `22` để GitHub kết nối vào EC2:
1. Vào **AWS Console** → **EC2** → chọn **Instances** của nhóm → tab **Security** → bấm vào **Security Group**.
2. Chọn **Edit inbound rules** → kiểm tra hoặc thêm rule:
   * **Type:** `SSH` (Port `22`)
   * **Source:** `Anywhere-IPv4` (`0.0.0.0/0`)
3. Bấm **Save rules**.

---

## Bước 2: Chuẩn bị script cập nhật trên máy chủ AWS (Làm 1 lần)
SSH vào máy chủ AWS và chạy 2 lệnh sau trong thư mục dự án:
```bash
cd ~/Smart-POS
chmod +x update.sh
```
*(Kiểm tra thêm bằng lệnh `git branch` xem server đang đứng ở nhánh nào — ví dụ `hbao` hoặc `main` — và báo lại cho nhóm).*

---

## Bước 3: Thêm 3 biến bí mật (Secrets) trên GitHub
> **Yêu cầu:** Tài khoản GitHub của bạn cần có quyền **Admin** trên Repo `Smart-POS` để thấy mục **Settings**.

1. Mở trang GitHub của dự án → vào **Settings** → bên trái chọn **Secrets and variables** → **Actions**.
2. Ở tab **Secrets** (mặc định), bấm nút xanh **New repository secret** để tạo lần lượt **3 biến** sau *(viết đúng chính xác tên biến)*:

| Tên Secret (`Name`) | Giá trị cần điền (`Secret`) |
| :--- | :--- |
| **`AWS_HOST`** | Địa chỉ **IPv4 Public** của máy ảo AWS (VD: `54.254.xxx.xxx`) |
| **`AWS_USER`** | Tên user SSH vào máy ảo (mặc định Ubuntu trên AWS là **`ubuntu`**) |
| **`AWS_SSH_KEY`** | Mở file khóa **`.pem`** bằng Notepad, copy **toàn bộ nội dung bên trong** (từ `-----BEGIN ... KEY-----` đến hết `-----END ... KEY-----`) dán vào đây |

*(Sau khi bấm **Add secret**, GitHub sẽ mã hóa kín 100%, không ai xem lại được nội dung key của bạn).*

---

## Hoàn tất!
Sau khi làm xong 3 bước trên, bạn nhắn lại cho nhóm biết:
1. Đã thêm đủ 3 Secrets lên GitHub.
2. Máy chủ AWS đang để ở nhánh nào (`hbao` hay `main`).
