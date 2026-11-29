package com.smartpos.sales_service.util;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/**
 * Tiện ích ký và xác thực chữ ký HMAC-SHA512 theo chuẩn VNPay 2.1.0.
 */
public final class VnPayCryptoUtil {

    private VnPayCryptoUtil() {
    }

    public static String hmacSHA512(String key, String data) {
        if (key == null || data == null) {
            throw new IllegalArgumentException("Key và Data ký HMAC-SHA512 không được null");
        }
        try {
            Mac hmac512 = Mac.getInstance("HmacSHA512");
            SecretKeySpec secretKey = new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA512");
            hmac512.init(secretKey);
            byte[] result = hmac512.doFinal(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(2 * result.length);
            for (byte b : result) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("Không thể tính chữ ký HMAC-SHA512", ex);
        }
    }

    /**
     * Xây dựng chuỗi hashData chuẩn VNPay 2.1.0 từ tham số đã sắp xếp tăng dần theo key.
     */
    private static String buildHashData(Map<String, String> params, StringBuilder queryOut) {
        Map<String, String> sorted = new TreeMap<>(params);
        StringBuilder hashData = new StringBuilder();
        boolean first = true;

        for (Map.Entry<String, String> entry : sorted.entrySet()) {
            String fieldName = entry.getKey();
            String fieldValue = entry.getValue();
            if (fieldName == null || fieldValue == null || fieldValue.isEmpty()) {
                continue;
            }
            if ("vnp_SecureHash".equals(fieldName) || "vnp_SecureHashType".equals(fieldName)) {
                continue;
            }

            String encodedValue = URLEncoder.encode(fieldValue, StandardCharsets.US_ASCII);
            if (!first) {
                hashData.append('&');
                if (queryOut != null) {
                    queryOut.append('&');
                }
            }
            hashData.append(fieldName).append('=').append(encodedValue);
            if (queryOut != null) {
                String encodedName = URLEncoder.encode(fieldName, StandardCharsets.US_ASCII);
                queryOut.append(encodedName).append('=').append(encodedValue);
            }
            first = false;
        }
        return hashData.toString();
    }

    /**
     * Xây dựng URL thanh toán đã sắp xếp tham số và đính kèm chữ ký vnp_SecureHash.
     */
    public static String buildSignedQueryUrl(String basePayUrl, Map<String, String> params, String secretKey) {
        StringBuilder query = new StringBuilder();
        String hashData = buildHashData(params, query);
        String secureHash = hmacSHA512(secretKey.trim(), hashData);
        query.append("&vnp_SecureHash=").append(secureHash);

        String separator = basePayUrl.contains("?") ? "&" : "?";
        return basePayUrl + separator + query;
    }

    /**
     * Xác thực chữ ký vnp_SecureHash trả về từ VNPay bằng so sánh constant-time tránh timing attack.
     */
    public static boolean verifySignature(Map<String, String> allParams, String secretKey) {
        if (allParams == null || allParams.isEmpty() || secretKey == null || secretKey.isBlank()) {
            return false;
        }
        String receivedHash = allParams.get("vnp_SecureHash");
        if (receivedHash == null || receivedHash.isBlank()) {
            return false;
        }

        String hashData = buildHashData(allParams, null);
        String expectedHash = hmacSHA512(secretKey.trim(), hashData);
        return MessageDigest.isEqual(
                expectedHash.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8),
                receivedHash.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8)
        );
    }
}
