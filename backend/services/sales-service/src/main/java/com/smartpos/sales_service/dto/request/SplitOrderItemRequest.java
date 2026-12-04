package com.smartpos.sales_service.dto.request;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SplitOrderItemRequest {

    @NotNull(message = "ID món ăn không được để trống")
    private Long orderItemId;

    @NotNull(message = "Số lượng tách không được để trống")
    @Min(value = 1, message = "Số lượng tách phải lớn hơn 0")
    private Integer quantity;
}
