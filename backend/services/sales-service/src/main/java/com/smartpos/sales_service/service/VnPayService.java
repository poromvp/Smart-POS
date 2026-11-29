package com.smartpos.sales_service.service;

import com.smartpos.sales_service.dto.request.CreateVnPayUrlRequest;
import com.smartpos.sales_service.dto.response.VnPayCallbackResponse;
import com.smartpos.sales_service.dto.response.VnPayCreateResponse;
import jakarta.servlet.http.HttpServletRequest;

import java.util.Map;

public interface VnPayService {
    VnPayCreateResponse createPaymentUrl(CreateVnPayUrlRequest request, HttpServletRequest httpRequest);

    Map<String, String> processIpnCallback(Map<String, String> params);

    VnPayCallbackResponse verifyReturnCallback(Map<String, String> params);
}
