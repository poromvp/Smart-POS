# Bộ Sơ đồ Kiến trúc Hệ thống — Smart POS & KDS

Tài liệu tổng hợp 3 nhóm sơ đồ phục vụ báo cáo đồ án, được trích xuất trực tiếp từ mã nguồn, schema khởi tạo CSDL (`init-scripts/01-init-all-databases.sql`) và cấu hình triển khai (`docker-compose.prod.yml`, `nginx/nginx.conf`).

> **Mẹo xuất ảnh nhanh:** Bạn có thể mở file này bằng Markdown Preview có hỗ trợ Mermaid (hoặc copy từng khối `mermaid` dán vào [mermaid.live](https://mermaid.live)) để tải ảnh PNG/SVG độ phân giải cao.

---

## 1. Sơ đồ Kiến trúc Hệ thống (System Architecture)

```mermaid
flowchart LR
    U["Người dùng<br/>(QR · POS · KDS · Admin)"]
    FE["Next.js Frontend (:3000)<br/>REST Proxy & STOMP Client"]
    GW["API Gateway (:8088)<br/>JWT · Rate Limit · Circuit Breaker · CORS"]

    subgraph MS["Microservices (Spring Boot 4.1 / Java 21)"]
        AUTH["auth-service (:8081)<br/>Auth & RBAC"]
        CAT["catalog-inventory-service (:8082)<br/>Menu · Bàn · Kho & BOM"]
        SALES["sales-service (:8083)<br/>Order · KDS · Thanh toán"]
    end

    subgraph DB["PostgreSQL 16"]
        ADB[("pos_identity_db")]
        CDB[("pos_catalog_inventory_db")]
        SDB[("pos_sales_db")]
    end

    EXT["VNPay / VietQR"]

    U --> FE
    FE <-->|"REST (/api/*) & WS (/ws-pos)"| GW
    GW --> AUTH --> ADB
    GW --> CAT --> CDB
    GW <--> SALES --> SDB
    SALES -.->|"OpenFeign (trừ kho)"| CAT
    SALES -.-> EXT
```

---

## 2. Sơ đồ Kiến trúc Dữ liệu (Data Architecture)

### 2.1. Tổng quan Database-per-Service & Tham chiếu Logic (Cross-DB)

Mỗi microservice sở hữu một database riêng biệt (không tạo khóa ngoại vật lý xuyên database). Liên kết dữ liệu giữa các service được thực hiện thông qua **Logical ID** và API đồng bộ:

```mermaid
flowchart LR
    subgraph ID_DB["pos_identity_db (auth-service)"]
        T_USER["users, roles, permissions,<br/>role_permissions, refresh_token"]
    end

    subgraph CAT_DB["pos_catalog_inventory_db (catalog-inventory-service)"]
        T_MENU["areas, dining_tables,<br/>categories, products, product_variants,<br/>modifier_groups, modifier_options"]
        T_INV["suppliers, ingredients, recipes (BOM),<br/>purchase_orders, purchase_order_items,<br/>inventory_transactions"]
    end

    subgraph SALES_DB["pos_sales_db (sales-service)"]
        T_ORD["orders, order_items,<br/>order_item_modifiers, outbox_events"]
        T_PAY["customers, promotions,<br/>point_transactions, payments, payment_settings"]
    end

    T_ORD -.->|"Logical ID: staff_id → users.id"| T_USER
    T_INV -.->|"Logical ID: purchase_orders.staff_id → users.id"| T_USER
    T_ORD -.->|"Logical ID: table_id → dining_tables.id<br/>product_id, variant_id, modifier_option_id"| T_MENU
    T_INV -.->|"Logical ID: inventory_transactions.order_item_id<br/>→ order_items.id"| T_ORD
```

### 2.2. ERD Chi tiết — `pos_identity_db` (Auth Service)

```mermaid
erDiagram
    roles ||--o{ users : "has"
    roles ||--o{ role_permissions : "assigned"
    permissions ||--o{ role_permissions : "granted"
    users ||--o{ refresh_token : "owns"

    roles {
        bigint id PK
        varchar name UK
        varchar description
        boolean is_system
    }
    permissions {
        bigint id PK
        varchar code UK
        varchar name
        varchar module
    }
    role_permissions {
        bigint role_id PK,FK
        bigint permission_id PK,FK
    }
    users {
        bigint id PK
        varchar username UK
        varchar password_hash
        varchar full_name
        varchar phone
        boolean is_active
        bigint role_id FK
    }
    refresh_token {
        bigint id PK
        bigint user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }
```

### 2.3. ERD Chi tiết — `pos_catalog_inventory_db` (Catalog & Inventory Service)

```mermaid
erDiagram
    areas ||--o{ dining_tables : "contains"
    categories ||--o{ products : "groups"
    products ||--o{ product_variants : "has sizes"
    products ||--o{ product_modifier_groups : "links"
    modifier_groups ||--o{ product_modifier_groups : "links"
    modifier_groups ||--o{ modifier_options : "contains"

    products ||--o{ recipes : "BOM"
    product_variants ||--o{ recipes : "BOM"
    modifier_options ||--o{ recipes : "BOM"
    ingredients ||--o{ recipes : "used in"

    suppliers ||--o{ purchase_orders : "supplies"
    purchase_orders ||--o{ purchase_order_items : "contains"
    ingredients ||--o{ purchase_order_items : "restocks"
    ingredients ||--o{ inventory_transactions : "tracks"
    purchase_order_items ||--o{ inventory_transactions : "logs import"

    areas {
        bigint id PK
        varchar name
    }
    dining_tables {
        bigint id PK
        bigint area_id FK
        varchar table_number
        int capacity
        varchar status
        varchar qr_code_token UK
    }
    categories {
        bigint id PK
        varchar name
        int display_order
        boolean is_active
    }
    products {
        bigint id PK
        bigint category_id FK
        varchar name
        varchar code UK
        decimal base_price
        boolean is_active
    }
    product_variants {
        bigint id PK
        bigint product_id FK
        varchar size_name
        decimal price_adjustment
        varchar sku UK
    }
    modifier_groups {
        bigint id PK
        varchar name
        boolean is_multiple
        boolean is_required
    }
    modifier_options {
        bigint id PK
        bigint group_id FK
        varchar name
        decimal price
    }
    suppliers {
        bigint id PK
        varchar name
        varchar phone
    }
    ingredients {
        bigint id PK
        varchar name
        varchar code UK
        varchar unit
        decimal current_stock
        decimal reserved_stock
        decimal min_threshold
    }
    recipes {
        bigint id PK
        bigint product_id FK
        bigint variant_id FK
        bigint modifier_option_id FK
        bigint ingredient_id FK
        decimal quantity_needed
    }
    purchase_orders {
        bigint id PK
        varchar po_number UK
        bigint supplier_id FK
        bigint staff_id "Logical ID"
        decimal total_amount
        varchar status
    }
    purchase_order_items {
        bigint id PK
        bigint purchase_order_id FK
        bigint ingredient_id FK
        decimal quantity
        decimal unit_price
    }
    inventory_transactions {
        bigint id PK
        bigint ingredient_id FK
        bigint order_item_id "Logical ID"
        bigint purchase_order_item_id FK
        decimal quantity
        varchar transaction_type
        varchar order_code
    }
```

### 2.4. ERD Chi tiết — `pos_sales_db` (Sales Service)

```mermaid
erDiagram
    customers ||--o{ orders : "places"
    promotions ||--o{ orders : "applies to"
    customers ||--o{ point_transactions : "earns/redeems"
    orders ||--o{ point_transactions : "references"
    orders ||--o{ order_items : "contains"
    order_items ||--o{ order_item_modifiers : "has"
    orders ||--o{ payments : "paid via"

    customers {
        bigint id PK
        varchar phone UK
        varchar full_name
        int current_points
        decimal total_spent
    }
    promotions {
        bigint id PK
        varchar code UK
        varchar name
        decimal discount_percent
        decimal max_discount_amount
        boolean is_active
    }
    orders {
        bigint id PK
        varchar order_code UK
        bigint table_id "Logical ID"
        bigint staff_id "Logical ID"
        bigint customer_id FK
        bigint promotion_id FK
        varchar order_type
        varchar status
        varchar payment_status
        decimal total_amount
        bigint version
    }
    order_items {
        bigint id PK
        bigint order_id FK
        bigint product_id "Logical ID"
        bigint variant_id "Logical ID"
        varchar name
        int quantity
        decimal unit_price
        varchar kds_status
    }
    order_item_modifiers {
        bigint id PK
        bigint order_item_id FK
        bigint modifier_option_id "Logical ID"
        decimal extra_price
    }
    payments {
        bigint id PK
        bigint order_id FK
        varchar payment_method
        decimal amount
        varchar status
        varchar transaction_ref
        timestamptz paid_at
    }
    point_transactions {
        bigint id PK
        bigint customer_id FK
        bigint order_id FK
        int points_change
        varchar type
    }
    payment_settings {
        bigint id PK
        varchar bank_id
        varchar account_number
        varchar account_name
        boolean is_active
    }
    outbox_events {
        bigint id PK
        varchar aggregate_type
        bigint aggregate_id
        varchar event_type
        jsonb payload
        boolean processed
    }
```

---

## 3. Sơ đồ Triển khai (Deployment Diagram)

Mô tả kiến trúc triển khai đóng gói bằng **Docker Compose** (`docker-compose.prod.yml`) và **Nginx Reverse Proxy** (`nginx/nginx.conf`):

```mermaid
flowchart LR
    Client["Trình duyệt<br/>(HTTP :80 / WS)"]

    subgraph Host["Docker Host — smartpos-net (bridge)"]
        NGX["smartpos-nginx-prod<br/>nginx:alpine (:80)"]
        FE["smartpos-frontend-prod<br/>Next.js (:3000)"]
        GW["smartpos-gateway-prod<br/>Gateway (:8088)"]

        subgraph Svc["Service Containers"]
            AUTH["smartpos-auth-prod (:8081)"]
            CAT["smartpos-catalog-prod (:8082)<br/>Volume: ./uploads"]
            SALES["smartpos-sales-prod (:8083)"]
        end

        PG["smartpos-postgres-prod<br/>postgres:16-alpine (:5432)<br/>Volume: postgres_prod_data"]
    end

    VNPAY["VNPay Sandbox"]

    Client --> NGX
    NGX -->|"/"| FE
    NGX -->|"/api, /uploads, /ws-pos"| GW
    GW --> AUTH & CAT & SALES
    AUTH & CAT & SALES --> PG
    SALES -.->|"OpenFeign"| CAT
    SALES -.->|"HTTPS"| VNPAY
```

> **Ghi chú môi trường Dev (`docker-compose.full.yml`):** Khi phát triển cục bộ, hệ thống bổ sung container `smartpos-pgadmin` (`:5050`) để quản trị CSDL và expose cổng PostgreSQL ra máy host (`5433:5432`).
