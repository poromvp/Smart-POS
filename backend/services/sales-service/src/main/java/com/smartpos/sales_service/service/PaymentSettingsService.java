package com.smartpos.sales_service.service;

import com.smartpos.sales_service.dto.request.PaymentSettingsRequest;
import com.smartpos.sales_service.dto.response.PaymentSettingsResponse;

public interface PaymentSettingsService {
    PaymentSettingsResponse getSettings();

    PaymentSettingsResponse updateSettings(PaymentSettingsRequest request);

    void ensureDefaultSettingsInitialized();
}
