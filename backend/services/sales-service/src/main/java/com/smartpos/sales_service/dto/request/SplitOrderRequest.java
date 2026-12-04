package com.smartpos.sales_service.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SplitOrderRequest {

    @NotBlank(message = "Số bàn đích không được để trống")
    private String targetTableNumber;

    @NotEmpty(message = "Danh sách món cần tách không được để trống")
    @Valid
    private List<SplitOrderItemRequest> items;
}
