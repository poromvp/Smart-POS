-- ==========================================================
-- MIGRATION 07: BỔ SUNG PHƯƠNG THỨC VNPAY & INDEX TRANSACTION_REF
-- ==========================================================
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
