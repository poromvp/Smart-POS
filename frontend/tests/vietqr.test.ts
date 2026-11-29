import assert from "node:assert/strict";
import test from "node:test";

import {
  stripVietnameseAccents,
  normalizeAccountName,
  sanitizeTransferContent,
  buildVietQrTransferInfo,
  buildVietQrImageUrl,
  generateVietQrPayload,
} from "../src/lib/utils/vietqr.ts";

test("stripVietnameseAccents and normalizeAccountName clean Vietnamese characters properly", () => {
  assert.equal(stripVietnameseAccents("Nguyễn Văn Đạt"), "Nguyen Van Dat");
  assert.equal(normalizeAccountName("  nguyễn   thị minh ánh  "), "NGUYEN THI MINH ANH");
});

test("sanitizeTransferContent strips special chars, accents and enforces max length", () => {
  const result = sanitizeTransferContent("Thanh toán đơn #ORD-20261126-ABC!! @Bàn 05", 30);
  assert.equal(result, "Thanh toan don ORD-20261126-AB");
  assert.ok(result.length <= 30);
});

test("buildVietQrTransferInfo prioritizes orderCode then falls back to tableName", () => {
  assert.equal(buildVietQrTransferInfo("ORD-20261126-001", "Bàn 01"), "TT ORD-20261126-001");
  assert.equal(buildVietQrTransferInfo(null, "Bàn 05"), "TT Ban 05");
  assert.equal(buildVietQrTransferInfo(null, null), "TT DON HANG SMARTPOS");
});

test("buildVietQrImageUrl generates dynamic img.vietqr.io Quicklink SVG URL with encoded params", () => {
  const url = buildVietQrImageUrl({
    bankId: "970422",
    accountNumber: "0901 234 567",
    template: "compact2",
    amount: 125000,
    addInfo: "TT ORD-20261126-ABC",
    accountName: "Nguyễn Văn A",
  });

  assert.ok(url.startsWith("https://img.vietqr.io/image/970422-0901234567-compact2.svg?"));
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("amount"), "125000");
  assert.equal(parsed.searchParams.get("addInfo"), "TT ORD-20261126-ABC");
  assert.equal(parsed.searchParams.get("accountName"), "NGUYEN VAN A");
});

test("generateVietQrPayload produces valid EMVCo NAPAS 247 payload ending with 4-hex CRC", () => {
  const payload = generateVietQrPayload({
    bankId: "970422",
    accountNumber: "0901234567",
    amount: 50000,
    addInfo: "TT TEST",
  });

  assert.ok(payload.startsWith("000201010212"));
  assert.ok(payload.includes("A000000727"));
  assert.ok(payload.includes("QRIBFTTA"));
  assert.ok(payload.includes("5303704"));
  assert.ok(payload.includes("540550000"));
  assert.ok(payload.includes("5802VN"));
  assert.match(payload, /6304[0-9A-F]{4}$/);
});
