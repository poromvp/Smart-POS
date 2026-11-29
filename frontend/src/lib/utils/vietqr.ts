export interface VietQrBankOption {
  bin: string;
  shortName: string;
  name: string;
}

export const VIETQR_BANKS: VietQrBankOption[] = [
  { bin: "970422", shortName: "MB", name: "MB Bank (Quân đội)" },
  { bin: "970436", shortName: "VCB", name: "Vietcombank (VCB)" },
  { bin: "970407", shortName: "TCB", name: "Techcombank (TCB)" },
  { bin: "970418", shortName: "BIDV", name: "BIDV" },
  { bin: "970415", shortName: "CTG", name: "VietinBank" },
  { bin: "970416", shortName: "ACB", name: "ACB (Á Châu)" },
  { bin: "970432", shortName: "VPB", name: "VPBank" },
  { bin: "970423", shortName: "TPB", name: "TPBank" },
  { bin: "970441", shortName: "VIB", name: "VIB" },
  { bin: "970403", shortName: "STB", name: "Sacombank" },
  { bin: "970437", shortName: "HDB", name: "HDBank" },
  { bin: "970448", shortName: "OCB", name: "OCB" },
  { bin: "970426", shortName: "MSB", name: "MSB" },
  { bin: "970443", shortName: "SHB", name: "SHB" },
  { bin: "970405", shortName: "AGR", name: "Agribank" },
  { bin: "546034", shortName: "CAKE", name: "CAKE by VPBank" },
  { bin: "963388", shortName: "TIMO", name: "Timo by BVBank" },
];

export function stripVietnameseAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normalizeAccountName(name: string): string {
  return stripVietnameseAccents(name).trim().replace(/\s+/g, " ").toUpperCase();
}

export function sanitizeTransferContent(input: string, maxLength = 50): string {
  const clean = stripVietnameseAccents(input)
    .replace(/[^A-Za-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, maxLength).trim();
}

export function buildVietQrTransferInfo(orderCode?: string | null, tableName?: string | null): string {
  if (orderCode && orderCode.trim()) {
    return sanitizeTransferContent(`TT ${orderCode.trim()}`);
  }
  if (tableName && tableName.trim()) {
    return sanitizeTransferContent(`TT ${tableName.trim()}`);
  }
  return "TT DON HANG SMARTPOS";
}

export function buildVietQrImageUrl(params: {
  bankId: string;
  accountNumber: string;
  template?: string;
  amount?: number;
  addInfo?: string;
  accountName?: string;
}): string {
  const bankId = params.bankId.trim();
  const accountNumber = params.accountNumber.trim().replace(/\s+/g, "");
  const template = (params.template || "compact2").trim();

  const query = new URLSearchParams();
  if (params.amount !== undefined && Number.isFinite(params.amount) && params.amount > 0) {
    query.set("amount", String(Math.round(params.amount)));
  }
  if (params.addInfo && params.addInfo.trim()) {
    query.set("addInfo", sanitizeTransferContent(params.addInfo));
  }
  if (params.accountName && params.accountName.trim()) {
    query.set("accountName", normalizeAccountName(params.accountName));
  }

  const qs = query.toString();
  return `https://img.vietqr.io/image/${encodeURIComponent(bankId)}-${encodeURIComponent(accountNumber)}-${encodeURIComponent(template)}.svg${qs ? `?${qs}` : ""}`;
}

function formatTlv(id: string, value: string): string {
  const len = String(value.length).padStart(2, "0");
  return `${id}${len}${value}`;
}

function crc16CcittFalse(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Tạo chuỗi EMVCo NAPAS 247 chuẩn VietQR dùng làm QR fallback offline khi img.vietqr.io bị chặn mạng.
 */
export function generateVietQrPayload(params: {
  bankId: string;
  accountNumber: string;
  amount?: number;
  addInfo?: string;
}): string {
  const bankId = params.bankId.trim();
  const accountNumber = params.accountNumber.trim().replace(/\s+/g, "");
  const roundedAmount =
    params.amount !== undefined && Number.isFinite(params.amount) && params.amount > 0
      ? String(Math.round(params.amount))
      : "";

  const beneficiary = formatTlv("00", bankId) + formatTlv("01", accountNumber);
  const napasInfo =
    formatTlv("00", "A000000727") +
    formatTlv("01", beneficiary) +
    formatTlv("02", "QRIBFTTA");

  let body =
    formatTlv("00", "01") +
    formatTlv("01", roundedAmount ? "12" : "11") +
    formatTlv("38", napasInfo) +
    formatTlv("53", "704");

  if (roundedAmount) {
    body += formatTlv("54", roundedAmount);
  }

  body += formatTlv("58", "VN");

  if (params.addInfo && params.addInfo.trim()) {
    const cleanInfo = sanitizeTransferContent(params.addInfo);
    if (cleanInfo) {
      body += formatTlv("62", formatTlv("08", cleanInfo));
    }
  }

  const withCrcTag = `${body}6304`;
  return `${withCrcTag}${crc16CcittFalse(withCrcTag)}`;
}
