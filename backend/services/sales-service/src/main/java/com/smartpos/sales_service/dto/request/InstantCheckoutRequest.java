package com.smartpos.sales_service.dto.request;

import com.smartpos.sales_service.entity.OrderType;
import com.smartpos.sales_service.entity.PaymentMethod;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class InstantCheckoutRequest {

    private Long tableId;
    private String tableNumber;
    private Long staffId;

    @Builder.Default
    private OrderType orderType = OrderType.DINE_IN;

    private String note;

    private Long customerId;
    private String customerPhone;
    private String promotionCode;
    private Integer pointsToRedeem;

    @NotEmpty(message = "Danh sách món ăn không được để trống")
    @Valid
    private List<CreateOrderItemRequest> items;

    @NotNull(message = "Phương thức thanh toán không được để trống")
    private PaymentMethod paymentMethod;

    private BigDecimal cashReceived;
    private String transactionRef;
    private String paymentNote;
}
