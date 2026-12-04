package com.smartpos.sales_service.service;

import com.smartpos.sales_service.client.InventoryClient;
import com.smartpos.sales_service.dto.request.MergeTableRequest;
import com.smartpos.sales_service.dto.request.SplitOrderItemRequest;
import com.smartpos.sales_service.dto.request.SplitOrderRequest;
import com.smartpos.sales_service.dto.request.TransferTableRequest;
import com.smartpos.sales_service.dto.response.OrderResponse;
import com.smartpos.sales_service.dto.response.SplitOrderResponse;
import com.smartpos.sales_service.entity.ItemKdsStatus;
import com.smartpos.sales_service.entity.Order;
import com.smartpos.sales_service.entity.OrderItem;
import com.smartpos.sales_service.entity.OrderStatus;
import com.smartpos.sales_service.entity.OrderType;
import com.smartpos.sales_service.repository.OrderRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@ActiveProfiles("test")
@SpringBootTest
class OrderTableOperationsIntegrationTest {

    @Autowired
    private OrderService orderService;

    @Autowired
    private OrderRepository orderRepository;

    @MockitoBean
    private InventoryClient inventoryClient;

    @AfterEach
    void tearDown() {
        orderRepository.deleteAll();
    }

    @Test
    @DisplayName("JPA Integration: transfer, merge và split bảo toàn OrderItem trong H2 database")
    void testTransferMergeSplit_Persistence() {
        Order orderA = Order.builder()
                .orderCode("ORD-INT-A")
                .tableNumber("T1")
                .orderType(OrderType.DINE_IN)
                .status(OrderStatus.PREPARING)
                .subtotal(new BigDecimal("60000"))
                .totalAmount(new BigDecimal("60000"))
                .build();
        orderA.addItem(OrderItem.builder()
                .productId(1L)
                .name("Trà Sữa")
                .quantity(2)
                .unitPrice(new BigDecimal("30000"))
                .modifierTotal(BigDecimal.ZERO)
                .totalPrice(new BigDecimal("60000"))
                .kdsStatus(ItemKdsStatus.COOKING)
                .build());
        orderA = orderRepository.saveAndFlush(orderA);

        Order orderB = Order.builder()
                .orderCode("ORD-INT-B")
                .tableNumber("T2")
                .orderType(OrderType.DINE_IN)
                .status(OrderStatus.PENDING)
                .subtotal(new BigDecimal("40000"))
                .totalAmount(new BigDecimal("40000"))
                .build();
        orderB.addItem(OrderItem.builder()
                .productId(2L)
                .name("Bạc Xỉu")
                .quantity(1)
                .unitPrice(new BigDecimal("40000"))
                .modifierTotal(BigDecimal.ZERO)
                .totalPrice(new BigDecimal("40000"))
                .kdsStatus(ItemKdsStatus.PENDING)
                .build());
        orderB = orderRepository.saveAndFlush(orderB);

        // 1. Transfer T1 -> T3
        OrderResponse transferred = orderService.transferTable(orderA.getId(), new TransferTableRequest("T3"));
        assertThat(transferred.getTableNumber()).isEqualTo("T3");

        // 2. Merge T2 (orderB) -> T3 (orderA)
        OrderResponse merged = orderService.mergeOrders(orderB.getId(), new MergeTableRequest(orderA.getId()));
        assertThat(merged.getItems()).hasSize(2);
        assertThat(merged.getTotalAmount()).isEqualByComparingTo("100000");

        // Verify persisted in DB (no orphanRemoval deletion of moved item)
        OrderResponse reloadedMerged = orderService.getOrderById(orderA.getId());
        assertThat(reloadedMerged.getItems()).hasSize(2);
        OrderResponse reloadedCancelled = orderService.getOrderById(orderB.getId());
        assertThat(reloadedCancelled.getStatus()).isEqualTo(OrderStatus.CANCELLED);
        assertThat(reloadedCancelled.getCancelReason()).isEqualTo("Gộp sang bàn T3");
        assertThat(reloadedCancelled.getTotalAmount()).isEqualByComparingTo("0");

        // 3. Split 1 Trà Sữa from T3 -> T4
        Long traSuaItemId = reloadedMerged.getItems().stream()
                .filter(i -> "Trà Sữa".equals(i.getName()))
                .findFirst()
                .orElseThrow()
                .getId();

        SplitOrderResponse splitRes = orderService.splitOrder(orderA.getId(), SplitOrderRequest.builder()
                .targetTableNumber("T4")
                .items(List.of(new SplitOrderItemRequest(traSuaItemId, 1)))
                .build());

        assertThat(splitRes.getSourceOrder().getTotalAmount()).isEqualByComparingTo("70000");
        assertThat(splitRes.getTargetOrder().getTableNumber()).isEqualTo("T4");
        assertThat(splitRes.getTargetOrder().getTotalAmount()).isEqualByComparingTo("30000");
        assertThat(splitRes.getTargetOrder().getItems().get(0).getKdsStatus()).isEqualTo(ItemKdsStatus.COOKING);
    }
}
