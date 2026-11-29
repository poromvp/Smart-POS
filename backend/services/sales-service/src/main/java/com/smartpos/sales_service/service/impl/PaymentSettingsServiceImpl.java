package com.smartpos.sales_service.service.impl;

import com.smartpos.sales_service.dto.request.PaymentSettingsRequest;
import com.smartpos.sales_service.dto.response.PaymentSettingsResponse;
import com.smartpos.sales_service.entity.PaymentSettings;
import com.smartpos.sales_service.repository.PaymentSettingsRepository;
import com.smartpos.sales_service.security.UserContext;
import com.smartpos.sales_service.security.UserContextHolder;
import com.smartpos.sales_service.service.PaymentSettingsService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.util.Locale;

@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentSettingsServiceImpl implements PaymentSettingsService {

    private final PaymentSettingsRepository paymentSettingsRepository;

    @Value("${VIETQR_BANK_ID:970422}")
    private String defaultBankId;

    @Value("${VIETQR_BANK_NAME:MB Bank (Quân đội)}")
    private String defaultBankName;

    @Value("${VIETQR_ACCOUNT_NO:0123456789}")
    private String defaultAccountNumber;

    @Value("${VIETQR_ACCOUNT_NAME:SMART POS RESTAURANT}")
    private String defaultAccountName;

    @Override
    @Transactional
    public PaymentSettingsResponse getSettings() {
        PaymentSettings settings = paymentSettingsRepository.findFirstByOrderByIdAsc()
                .orElseGet(this::createDefaultSettings);
        return mapToResponse(settings);
    }

    @Override
    @Transactional
    public PaymentSettingsResponse updateSettings(PaymentSettingsRequest request) {
        PaymentSettings settings = paymentSettingsRepository.findFirstByOrderByIdAsc()
                .orElseGet(PaymentSettings::new);

        settings.setBankId(request.getBankId().trim());
        settings.setBankName(request.getBankName().trim());
        settings.setAccountNumber(request.getAccountNumber().trim().replaceAll("\\s+", ""));
        settings.setAccountName(normalizeAccountName(request.getAccountName()));
        settings.setTemplate(request.getTemplate() != null && !request.getTemplate().isBlank()
                ? request.getTemplate().trim()
                : "compact2");
        settings.setIsActive(request.getIsActive() != null ? request.getIsActive() : Boolean.TRUE);

        UserContext ctx = UserContextHolder.getContext();
        settings.setUpdatedBy(ctx != null && ctx.getUsername() != null ? ctx.getUsername() : "Admin");

        PaymentSettings saved = paymentSettingsRepository.save(settings);
        log.info("Đã cập nhật cấu hình VietQR: {} - {} ({}) bởi {}",
                saved.getBankName(), saved.getAccountNumber(), saved.getAccountName(), saved.getUpdatedBy());
        return mapToResponse(saved);
    }

    @Override
    @Transactional
    public void ensureDefaultSettingsInitialized() {
        if (paymentSettingsRepository.count() == 0) {
            createDefaultSettings();
            log.info(">>> Đã khởi tạo cấu hình tài khoản VietQR mặc định.");
        }
    }

    private PaymentSettings createDefaultSettings() {
        PaymentSettings settings = PaymentSettings.builder()
                .bankId(defaultBankId)
                .bankName(defaultBankName)
                .accountNumber(defaultAccountNumber)
                .accountName(normalizeAccountName(defaultAccountName))
                .template("compact2")
                .isActive(true)
                .updatedBy("System")
                .build();
        return paymentSettingsRepository.save(settings);
    }

    private String normalizeAccountName(String name) {
        if (name == null) {
            return "";
        }
        String normalized = Normalizer.normalize(name.trim(), Normalizer.Form.NFD)
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D');
        return normalized.toUpperCase(Locale.ROOT);
    }

    private PaymentSettingsResponse mapToResponse(PaymentSettings settings) {
        return PaymentSettingsResponse.builder()
                .id(settings.getId())
                .bankId(settings.getBankId())
                .bankName(settings.getBankName())
                .accountNumber(settings.getAccountNumber())
                .accountName(settings.getAccountName())
                .template(settings.getTemplate())
                .isActive(settings.getIsActive())
                .updatedBy(settings.getUpdatedBy())
                .updatedAt(settings.getUpdatedAt())
                .build();
    }
}
