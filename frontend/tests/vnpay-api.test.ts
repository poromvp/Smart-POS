import test from "node:test";
import assert from "node:assert/strict";
import { createVnPayPaymentUrl, verifyVnPayReturn } from "../src/lib/api.ts";

if (typeof (globalThis as { window?: unknown }).window === "undefined") {
  (globalThis as { window?: unknown }).window = globalThis;
}

test("createVnPayPaymentUrl posts payload to /api/sales/payments/vnpay/create-url", async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";
  let capturedMethod = "";
  let capturedBody = "";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = input.toString();
    capturedMethod = init?.method || "";
    capturedBody = typeof init?.body === "string" ? init.body : "";
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          paymentUrl: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=VNP10T1",
          txnRef: "VNP10T1",
          orderId: 10,
          orderCode: "ORD-10",
          amount: 120000,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof globalThis.fetch;

  try {
    const res = await createVnPayPaymentUrl({
      orderId: 10,
      bankCode: "NCB",
      returnUrl: "http://localhost:3000/payment/vnpay-return",
    });

    assert.equal(capturedUrl, "/api/sales/payments/vnpay/create-url");
    assert.equal(capturedMethod, "POST");
    assert.deepEqual(JSON.parse(capturedBody), {
      orderId: 10,
      bankCode: "NCB",
      returnUrl: "http://localhost:3000/payment/vnpay-return",
    });
    assert.equal(res.txnRef, "VNP10T1");
    assert.equal(res.amount, 120000);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("verifyVnPayReturn strips leading '?' and calls verify-return endpoint", async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = "";

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    capturedUrl = input.toString();
    return new Response(
      JSON.stringify({
        success: true,
        data: {
          success: true,
          responseCode: "00",
          message: "Thanh toán VNPay thành công!",
          txnRef: "VNP10T1",
          bankCode: "NCB",
          transactionNo: "14500123",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof globalThis.fetch;

  try {
    const res = await verifyVnPayReturn("?vnp_TxnRef=VNP10T1&vnp_ResponseCode=00&vnp_SecureHash=abc");
    assert.equal(
      capturedUrl,
      "/api/sales/payments/vnpay/verify-return?vnp_TxnRef=VNP10T1&vnp_ResponseCode=00&vnp_SecureHash=abc"
    );
    assert.equal(res.success, true);
    assert.equal(res.bankCode, "NCB");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
