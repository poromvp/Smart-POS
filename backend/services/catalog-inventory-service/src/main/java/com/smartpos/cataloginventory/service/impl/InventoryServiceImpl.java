package com.smartpos.cataloginventory.service.impl;

import com.smartpos.cataloginventory.domain.*;
import com.smartpos.cataloginventory.dto.request.DeductInventoryRequest;
import com.smartpos.cataloginventory.dto.request.InventoryAdjustmentRequest;
import com.smartpos.cataloginventory.dto.response.InventoryAdjustmentResponse;
import com.smartpos.cataloginventory.dto.request.DeductItemRequest;
import com.smartpos.cataloginventory.dto.response.DeductInventoryResponse;
import com.smartpos.cataloginventory.dto.response.InventoryTransactionResponse;
import com.smartpos.cataloginventory.dto.response.LowStockAlertResponse;
import com.smartpos.cataloginventory.exception.DuplicateResourceException;
import com.smartpos.cataloginventory.exception.InsufficientStockException;
import com.smartpos.cataloginventory.exception.InvalidOperationException;
import com.smartpos.cataloginventory.exception.ResourceNotFoundException;
import com.smartpos.cataloginventory.repository.*;
import com.smartpos.cataloginventory.service.InventoryService;
import lombok.RequiredArgsConstructor;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class InventoryServiceImpl implements InventoryService {
    private final IngredientRepository ingredientRepository;
    private final RecipeRepository recipeRepository;
    private final InventoryTransactionRepository inventoryTransactionRepository;
    private final ProductRepository productRepository;
    private final ProductVariantRepository productVariantRepository;
    private final ModifierOptionRepository modifierOptionRepository;

    @Override
    @Transactional
    public DeductInventoryResponse deductInventory(DeductInventoryRequest request) {
        String orderCode = request.getOrderCode().trim();
        List<DeductItemRequest> items = request.getItems();

        validateItems(items);

        // 1. Tổng nguyên liệu cần = Σ (định lượng công thức × số lượng món)
        Map<Long, BigDecimal> required = calculateRequiredIngredients(items);
        if (required.isEmpty()) {
            // Các món trong đơn đều chưa có công thức: không có gì để trừ
            return DeductInventoryResponse.builder().orderCode(orderCode).deductions(List.of()).build();
        }

        // 2. Khóa bi quan các dòng nguyên liệu (đã sắp xếp theo id để tránh deadlock)
        Map<Long, Ingredient> locked = ingredientRepository.findAllByIdWithLock(required.keySet()).stream()
                .collect(Collectors.toMap(Ingredient::getId, Function.identity()));

        // Kiểm tra trùng đơn SAU khi đã giữ khóa: hai request cùng orderCode sẽ bị tuần tự hóa
        if (inventoryTransactionRepository.existsByOrderCodeAndTransactionType(
                orderCode, InventoryTransactionType.SALE_DEDUCT)) {
            throw new DuplicateResourceException("Đơn hàng '" + orderCode + "' đã được trừ kho trước đó");
        }

        boolean releaseReserved = !Boolean.FALSE.equals(request.getReleaseReserved());

        // 3. Kiểm tra đủ tồn kho cho toàn bộ nguyên liệu trước khi trừ bất kỳ thứ gì
        for (Map.Entry<Long, BigDecimal> entry : required.entrySet()) {
            Ingredient ingredient = locked.get(entry.getKey());
            if (ingredient == null) {
                throw new ResourceNotFoundException("Không tìm thấy nguyên liệu với ID: " + entry.getKey());
            }
            BigDecimal checkStock = releaseReserved ? ingredient.getCurrentStock() : ingredient.getAvailableStock();
            if (checkStock.compareTo(entry.getValue()) < 0) {
                throw new InsufficientStockException(
                        ingredient.getId(), ingredient.getName(), checkStock, entry.getValue());
            }
        }

        // 4 + 5. Trừ kho và ghi thẻ kho SALE_DEDUCT (số lượng âm)
        List<InventoryTransaction> transactions = new ArrayList<>();
        List<DeductInventoryResponse.IngredientDeduction> deductions = new ArrayList<>();

        for (Map.Entry<Long, BigDecimal> entry : required.entrySet()) {
            Ingredient ingredient = locked.get(entry.getKey());
            BigDecimal needed = entry.getValue();
            BigDecimal before = ingredient.getCurrentStock();
            BigDecimal after = before.subtract(needed);

            ingredient.setCurrentStock(after);
            if (releaseReserved) {
                BigDecimal currentReserved = ingredient.getReservedStock() != null
                        ? ingredient.getReservedStock()
                        : BigDecimal.ZERO;
                BigDecimal toRelease = currentReserved.min(needed);
                ingredient.setReservedStock(currentReserved.subtract(toRelease).max(BigDecimal.ZERO));
            }

            transactions.add(InventoryTransaction.builder()
                    .ingredient(ingredient)
                    .orderCode(orderCode)
                    .quantity(needed.negate())
                    .transactionType(InventoryTransactionType.SALE_DEDUCT)
                    .build());

            deductions.add(DeductInventoryResponse.IngredientDeduction.builder()
                    .ingredientId(ingredient.getId())
                    .ingredientName(ingredient.getName())
                    .unit(ingredient.getUnit())
                    .quantityDeducted(needed)
                    .stockBefore(before)
                    .stockAfter(after)
                    .build());
        }
        inventoryTransactionRepository.saveAll(transactions);

        return DeductInventoryResponse.builder().orderCode(orderCode).deductions(deductions).build();
    }

    @Override
    @Transactional
    public DeductInventoryResponse reserveInventory(DeductInventoryRequest request) {
        String orderCode = request.getOrderCode().trim();
        List<DeductItemRequest> items = request.getItems();

        validateItems(items);

        Map<Long, BigDecimal> required = calculateRequiredIngredients(items);
        if (required.isEmpty()) {
            return DeductInventoryResponse.builder().orderCode(orderCode).deductions(List.of()).build();
        }

        Map<Long, Ingredient> locked = ingredientRepository.findAllByIdWithLock(required.keySet()).stream()
                .collect(Collectors.toMap(Ingredient::getId, Function.identity()));

        for (Map.Entry<Long, BigDecimal> entry : required.entrySet()) {
            Ingredient ingredient = locked.get(entry.getKey());
            if (ingredient == null) {
                throw new ResourceNotFoundException("Không tìm thấy nguyên liệu với ID: " + entry.getKey());
            }
            BigDecimal available = ingredient.getAvailableStock();
            if (available.compareTo(entry.getValue()) < 0) {
                throw new InsufficientStockException(
                        ingredient.getId(), ingredient.getName(), available, entry.getValue());
            }
        }

        List<DeductInventoryResponse.IngredientDeduction> reservations = new ArrayList<>();
        for (Map.Entry<Long, BigDecimal> entry : required.entrySet()) {
            Ingredient ingredient = locked.get(entry.getKey());
            BigDecimal needed = entry.getValue();
            BigDecimal availableBefore = ingredient.getAvailableStock();
            BigDecimal currentReserved = ingredient.getReservedStock() != null
                    ? ingredient.getReservedStock()
                    : BigDecimal.ZERO;

            ingredient.setReservedStock(currentReserved.add(needed));

            reservations.add(DeductInventoryResponse.IngredientDeduction.builder()
                    .ingredientId(ingredient.getId())
                    .ingredientName(ingredient.getName())
                    .unit(ingredient.getUnit())
                    .quantityDeducted(needed)
                    .stockBefore(availableBefore)
                    .stockAfter(availableBefore.subtract(needed))
                    .build());
        }

        return DeductInventoryResponse.builder().orderCode(orderCode).deductions(reservations).build();
    }

    @Override
    @Transactional
    public DeductInventoryResponse releaseInventory(DeductInventoryRequest request) {
        String orderCode = request.getOrderCode().trim();
        List<DeductItemRequest> items = request.getItems();

        validateItems(items);

        Map<Long, BigDecimal> required = calculateRequiredIngredients(items);
        if (required.isEmpty()) {
            return DeductInventoryResponse.builder().orderCode(orderCode).deductions(List.of()).build();
        }

        Map<Long, Ingredient> locked = ingredientRepository.findAllByIdWithLock(required.keySet()).stream()
                .collect(Collectors.toMap(Ingredient::getId, Function.identity()));

        List<DeductInventoryResponse.IngredientDeduction> releases = new ArrayList<>();
        for (Map.Entry<Long, BigDecimal> entry : required.entrySet()) {
            Ingredient ingredient = locked.get(entry.getKey());
            if (ingredient == null) {
                continue;
            }
            BigDecimal toRelease = entry.getValue();
            BigDecimal availableBefore = ingredient.getAvailableStock();
            BigDecimal currentReserved = ingredient.getReservedStock() != null
                    ? ingredient.getReservedStock()
                    : BigDecimal.ZERO;
            BigDecimal nextReserved = currentReserved.subtract(toRelease).max(BigDecimal.ZERO);
            BigDecimal actualReleased = currentReserved.subtract(nextReserved);

            ingredient.setReservedStock(nextReserved);

            releases.add(DeductInventoryResponse.IngredientDeduction.builder()
                    .ingredientId(ingredient.getId())
                    .ingredientName(ingredient.getName())
                    .unit(ingredient.getUnit())
                    .quantityDeducted(actualReleased)
                    .stockBefore(availableBefore)
                    .stockAfter(ingredient.getAvailableStock())
                    .build());
        }

        return DeductInventoryResponse.builder().orderCode(orderCode).deductions(releases).build();
    }

    @Override
    @Transactional
    public InventoryAdjustmentResponse adjustInventory(InventoryAdjustmentRequest request) {
        if (request.getType() != InventoryTransactionType.AUDIT_ADJUST &&
                request.getType() != InventoryTransactionType.SPOILAGE) {
            throw new InvalidOperationException("Chỉ hỗ trợ loại giao dịch AUDIT_ADJUST hoặc SPOILAGE");
        }

        Ingredient ingredient = ingredientRepository.findByIdWithLock(request.getIngredientId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy nguyên liệu với ID: " + request.getIngredientId()));

        BigDecimal before = ingredient.getCurrentStock();
        BigDecimal after;
        BigDecimal diff;

        if (request.getType() == InventoryTransactionType.SPOILAGE) {
            if (request.getQuantity() == null || request.getQuantity().compareTo(BigDecimal.ZERO) <= 0) {
                throw new InvalidOperationException("Số lượng xuất hủy phải lớn hơn 0");
            }
            if (before.compareTo(request.getQuantity()) < 0) {
                throw new InsufficientStockException(ingredient.getId(), ingredient.getName(), before, request.getQuantity());
            }
            diff = request.getQuantity().negate();
            after = before.add(diff);
        } else {
            if (request.getActualStock() != null) {
                if (request.getActualStock().compareTo(BigDecimal.ZERO) < 0) {
                    throw new InvalidOperationException("Số lượng kiểm kê thực tế không được âm");
                }
                after = request.getActualStock();
                diff = after.subtract(before);
            } else if (request.getQuantity() != null) {
                diff = request.getQuantity();
                after = before.add(diff);
                if (after.compareTo(BigDecimal.ZERO) < 0) {
                    throw new InvalidOperationException("Tồn kho sau điều chỉnh không được âm");
                }
            } else {
                throw new InvalidOperationException("Cần nhập số lượng thực tế đếm được (actualStock) hoặc số lượng chênh lệch (quantity)");
            }
        }

        ingredient.setCurrentStock(after);
        ingredientRepository.save(ingredient);

        String note = (request.getReason() != null && !request.getReason().isBlank())
                ? request.getReason().trim()
                : (request.getType() == InventoryTransactionType.SPOILAGE ? "Xuất hủy hàng hỏng" : "Cân bằng kiểm kê");

        InventoryTransaction tx = InventoryTransaction.builder()
                .ingredient(ingredient)
                .quantity(diff)
                .transactionType(request.getType())
                .orderCode(note)
                .build();

        InventoryTransaction savedTx = inventoryTransactionRepository.save(tx);

        return InventoryAdjustmentResponse.builder()
                .transactionId(savedTx.getId())
                .ingredientId(ingredient.getId())
                .ingredientName(ingredient.getName())
                .unit(ingredient.getUnit())
                .stockBefore(before)
                .stockAfter(after)
                .diffQuantity(diff)
                .type(request.getType())
                .reason(note)
                .createdAt(savedTx.getCreatedAt() != null ? savedTx.getCreatedAt() : LocalDateTime.now())
                .build();
    }

    private Map<Long, BigDecimal> calculateRequiredIngredients(List<DeductItemRequest> items) {
        Set<Long> productIds = new HashSet<>();
        Set<Long> variantIds = new HashSet<>();
        Set<Long> optionIds = new HashSet<>();
        for (DeductItemRequest item : items) {
            productIds.add(item.getProductId());
            if (item.getVariantId() != null) variantIds.add(item.getVariantId());
            if (item.getModifierOptionIds() != null) {
                optionIds.addAll(item.getModifierOptionIds());
            }
        }

        List<Recipe> recipes = recipeRepository.findApplicableRecipes(
                nonEmpty(productIds), nonEmpty(variantIds), nonEmpty(optionIds));

        // TreeMap: duyệt theo id tăng dần, thông báo thiếu hàng ổn định
        Map<Long, BigDecimal> required = new TreeMap<>();
        for (DeductItemRequest item : items) {
            BigDecimal quantity = BigDecimal.valueOf(item.getQuantity());

            // 1. Định lượng món gốc (Base recipe)
            for (Recipe recipe : recipes) {
                if (recipe.getProduct() != null && recipe.getVariant() == null && recipe.getModifierOption() == null
                        && recipe.getProduct().getId().equals(item.getProductId())) {
                    required.merge(recipe.getIngredient().getId(),
                            recipe.getQuantityNeeded().multiply(quantity),
                            BigDecimal::add);
                }
            }

            // 2. Định lượng biến thể Size
            if (item.getVariantId() != null) {
                for (Recipe recipe : recipes) {
                    if (recipe.getVariant() != null && recipe.getVariant().getId().equals(item.getVariantId())) {
                        required.merge(recipe.getIngredient().getId(),
                                recipe.getQuantityNeeded().multiply(quantity),
                                BigDecimal::add);
                    }
                }
            }

            // 3. Định lượng Topping/Tùy chọn: ưu tiên theo món, nếu không có fallback toàn cục
            if (item.getModifierOptionIds() != null && !item.getModifierOptionIds().isEmpty()) {
                for (Long optionId : item.getModifierOptionIds()) {
                    List<Recipe> forProduct = recipes.stream()
                            .filter(r -> r.getModifierOption() != null
                                    && r.getModifierOption().getId().equals(optionId)
                                    && r.getProduct() != null
                                    && r.getProduct().getId().equals(item.getProductId()))
                            .toList();
                    List<Recipe> matched = !forProduct.isEmpty()
                            ? forProduct
                            : recipes.stream()
                                    .filter(r -> r.getModifierOption() != null
                                            && r.getModifierOption().getId().equals(optionId)
                                            && r.getProduct() == null)
                                    .toList();
                    for (Recipe recipe : matched) {
                        required.merge(recipe.getIngredient().getId(),
                                recipe.getQuantityNeeded().multiply(quantity),
                                BigDecimal::add);
                    }
                }
            }
        }
        return required;
    }

    private void validateItems(List<DeductItemRequest> items) {
        Set<Long> productIds = items.stream().map(DeductItemRequest::getProductId).collect(Collectors.toSet());
        Set<Long> variantIds = items.stream().map(DeductItemRequest::getVariantId)
                .filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> optionIds = items.stream().flatMap(i -> i.getModifierOptionIds().stream())
                .collect(Collectors.toSet());

        Map<Long, Product> products = productRepository.findAllWithModifiersById(productIds).stream()
                .collect(Collectors.toMap(Product::getId, Function.identity()));
        Map<Long, ProductVariant> variants = productVariantRepository.findAllById(variantIds).stream()
                .collect(Collectors.toMap(ProductVariant::getId, Function.identity()));
        Set<Long> existingOptionIds = modifierOptionRepository.findAllById(optionIds).stream()
                .map(ModifierOption::getId).collect(Collectors.toSet());

        for (DeductItemRequest item : items) {
            Product product = products.get(item.getProductId());
            if (product == null) {
                throw new ResourceNotFoundException("Không tìm thấy món với ID: " + item.getProductId());
            }
            if (item.getVariantId() != null) {
                ProductVariant variant = variants.get(item.getVariantId());
                if (variant == null || !variant.getProduct().getId().equals(item.getProductId())) {
                    throw new InvalidOperationException(
                            "Size ID " + item.getVariantId() + " không thuộc món ID " + item.getProductId());
                }
            }

            // Tập hợp toàn bộ optionId hợp lệ thuộc các nhóm tùy chọn được gắn trên món này
            Set<Long> allowedOptionIds = product.getModifierGroups().stream()
                    .flatMap(g -> g.getOptions().stream())
                    .map(ModifierOption::getId)
                    .collect(Collectors.toSet());

            for (Long optionId : item.getModifierOptionIds()) {
                if (!existingOptionIds.contains(optionId)) {
                    throw new ResourceNotFoundException("Không tìm thấy tùy chọn với ID: " + optionId);
                }
                if (!allowedOptionIds.contains(optionId)) {
                    throw new InvalidOperationException(
                            "Tùy chọn ID " + optionId + " không thuộc nhóm tùy chọn của món '" + product.getName() + "'");
                }
            }
        }
    }

    // Tránh mệnh đề "IN ()" rỗng gây lỗi SQL trên PostgreSQL
    private Collection<Long> nonEmpty(Set<Long> ids) {
        return ids.isEmpty() ? List.of(-1L) : ids;
    }

    @Override
    @Transactional(readOnly = true)
    public List<LowStockAlertResponse> getLowStockAlerts() {
        List<Ingredient> lowStockIngredients = ingredientRepository.findLowStockIngredients();

        return lowStockIngredients.stream()
                .map(ing -> {
                    BigDecimal stock = ing.getCurrentStock() != null ? ing.getCurrentStock() : BigDecimal.ZERO;
                    BigDecimal min = ing.getMinThreshold() != null ? ing.getMinThreshold() : BigDecimal.ZERO;
                    BigDecimal cost = ing.getCostPerUnit() != null ? ing.getCostPerUnit() : BigDecimal.ZERO;

                    BigDecimal deficit = min.subtract(stock).max(BigDecimal.ZERO);

                    BigDecimal stockPct = BigDecimal.ZERO;
                    if (min.compareTo(BigDecimal.ZERO) > 0) {
                        stockPct = stock.divide(min, 4, RoundingMode.HALF_UP)
                                .multiply(BigDecimal.valueOf(100))
                                .setScale(1, RoundingMode.HALF_UP);
                    }

                    BigDecimal estimatedCost = deficit.multiply(cost).setScale(2, RoundingMode.HALF_UP);

                    // Gợi ý lượng nhập: bù đủ ngưỡng tối thiểu x 2 để tạo vùng đệm an toàn
                    BigDecimal suggestedQty = min.multiply(BigDecimal.valueOf(2)).subtract(stock).max(deficit);

                    return LowStockAlertResponse.builder()
                            .ingredientId(ing.getId())
                            .ingredientName(ing.getName())
                            .ingredientCode(ing.getCode())
                            .unit(ing.getUnit())
                            .currentStock(stock)
                            .minThreshold(min)
                            .deficit(deficit)
                            .stockPercentage(stockPct)
                            .costPerUnit(cost)
                            .estimatedReorderCost(estimatedCost)
                            .suggestedReorderQuantity(suggestedQty)
                            .build();
                })
                .sorted(Comparator.comparing(LowStockAlertResponse::getStockPercentage))
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public List<InventoryTransactionResponse> getTransactions(
            Long ingredientId,
            InventoryTransactionType type,
            String search,
            LocalDateTime fromDate,
            LocalDateTime toDate) {

        Specification<InventoryTransaction> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (ingredientId != null) {
                predicates.add(cb.equal(root.get("ingredient").get("id"), ingredientId));
            }
            if (type != null) {
                predicates.add(cb.equal(root.get("transactionType"), type));
            }
            if (search != null && !search.isBlank()) {
                String pattern = "%" + search.trim().toLowerCase() + "%";
                predicates.add(cb.or(
                        cb.like(cb.lower(root.get("orderCode")), pattern),
                        cb.like(cb.lower(root.get("ingredient").get("name")), pattern),
                        cb.like(cb.lower(root.get("ingredient").get("code")), pattern)
                ));
            }
            if (fromDate != null) {
                predicates.add(cb.greaterThanOrEqualTo(root.get("createdAt"), fromDate));
            }
            if (toDate != null) {
                predicates.add(cb.lessThanOrEqualTo(root.get("createdAt"), toDate));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Sort sort = Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id"));
        List<InventoryTransaction> list = inventoryTransactionRepository.findAll(spec, sort);

        return list.stream()
                .map(tx -> InventoryTransactionResponse.builder()
                        .id(tx.getId())
                        .ingredientId(tx.getIngredient().getId())
                        .ingredientName(tx.getIngredient().getName())
                        .ingredientCode(tx.getIngredient().getCode())
                        .unit(tx.getIngredient().getUnit())
                        .quantity(tx.getQuantity())
                        .transactionType(tx.getTransactionType())
                        .orderCode(tx.getOrderCode())
                        .orderItemId(tx.getOrderItemId())
                        .purchaseOrderItemId(tx.getPurchaseOrderItem() != null ? tx.getPurchaseOrderItem().getId() : null)
                        .createdAt(tx.getCreatedAt())
                        .build())
                .toList();
    }
}
