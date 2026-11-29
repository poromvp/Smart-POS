package com.smartpos.sales_service.util;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class VnPayCryptoUtilTest {

    private static final String SECRET = "SANDBOXTESTSECRETKEY1234567890";

    @Test
    @DisplayName("hmacSHA512 sinh chuỗi hex 128 ký tự và từ chối tham số null")
    void hmacSha512_ProducesHexAndValidatesNulls() {
        String signature = VnPayCryptoUtil.hmacSHA512(SECRET, "vnp_Amount=10000000&vnp_TmnCode=TEST01");
        assertThat(signature).matches("^[0-9a-f]{128}$");

        assertThatThrownBy(() -> VnPayCryptoUtil.hmacSHA512(null, "data"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> VnPayCryptoUtil.hmacSHA512(SECRET, null))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("buildSignedQueryUrl sắp xếp key theo alphabet, bỏ giá trị rỗng và xác thực lại thành công")
    void buildSignedQueryUrl_AndVerifySignature_RoundTripSuccess() {
        Map<String, String> params = new LinkedHashMap<>();
        params.put("vnp_TmnCode", "TESTTMN1");
        params.put("vnp_Amount", "15000000");
        params.put("vnp_OrderInfo", "Thanh toan don hang ORD-2026-001");
        params.put("vnp_EmptyIgnored", "");
        params.put("vnp_NullIgnored", null);
        params.put("vnp_SecureHash", "should-be-ignored");

        String url = VnPayCryptoUtil.buildSignedQueryUrl(
                "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
                params,
                SECRET
        );

        assertThat(url).startsWith("https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?");
        assertThat(url).doesNotContain("vnp_EmptyIgnored");
        assertThat(url).doesNotContain("vnp_NullIgnored");
        // Verify alphabetical order: vnp_Amount before vnp_OrderInfo before vnp_TmnCode
        assertThat(url.indexOf("vnp_Amount=")).isLessThan(url.indexOf("vnp_OrderInfo="));
        assertThat(url.indexOf("vnp_OrderInfo=")).isLessThan(url.indexOf("vnp_TmnCode="));

        Map<String, String> parsed = parseQuery(url);
        assertThat(VnPayCryptoUtil.verifySignature(parsed, SECRET)).isTrue();
    }

    @Test
    @DisplayName("verifySignature từ chối khi sửa số tiền, sai secret hoặc thiếu chữ ký")
    void verifySignature_RejectsTamperedOrInvalidData() {
        Map<String, String> params = new HashMap<>();
        params.put("vnp_TmnCode", "TESTTMN1");
        params.put("vnp_Amount", "5000000");
        params.put("vnp_TxnRef", "VNP10T123");

        String url = VnPayCryptoUtil.buildSignedQueryUrl("https://sandbox.vnpayment.vn/pay", params, SECRET);
        Map<String, String> validParams = parseQuery(url);

        Map<String, String> tamperedAmount = new HashMap<>(validParams);
        tamperedAmount.put("vnp_Amount", "100000");
        assertThat(VnPayCryptoUtil.verifySignature(tamperedAmount, SECRET)).isFalse();

        assertThat(VnPayCryptoUtil.verifySignature(validParams, "WRONGSECRETKEY")).isFalse();

        Map<String, String> missingHash = new HashMap<>(validParams);
        missingHash.remove("vnp_SecureHash");
        assertThat(VnPayCryptoUtil.verifySignature(missingHash, SECRET)).isFalse();
        assertThat(VnPayCryptoUtil.verifySignature(Map.of(), SECRET)).isFalse();
    }

    private Map<String, String> parseQuery(String url) {
        String rawQuery = URI.create(url).getRawQuery();
        Map<String, String> result = new HashMap<>();
        for (String pair : rawQuery.split("&")) {
            int idx = pair.indexOf('=');
            String key = URLDecoder.decode(pair.substring(0, idx), StandardCharsets.US_ASCII);
            String value = URLDecoder.decode(pair.substring(idx + 1), StandardCharsets.US_ASCII);
            result.put(key, value);
        }
        return result;
    }
}
