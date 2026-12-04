package com.smartpos.cataloginventory.service.impl;

import com.smartpos.cataloginventory.domain.Category;
import com.smartpos.cataloginventory.domain.Ingredient;
import com.smartpos.cataloginventory.domain.ModifierGroup;
import com.smartpos.cataloginventory.domain.ModifierOption;
import com.smartpos.cataloginventory.domain.Product;
import com.smartpos.cataloginventory.domain.ProductVariant;
import com.smartpos.cataloginventory.domain.Recipe;
import com.smartpos.cataloginventory.dto.request.ProductCreateRequest;
import com.smartpos.cataloginventory.dto.request.ProductUpdateRequest;
import com.smartpos.cataloginventory.dto.request.ProductVariantRequest;
import com.smartpos.cataloginventory.dto.response.CategoryMenuResponse;
import com.smartpos.cataloginventory.dto.response.ModifierGroupResponse;
import com.smartpos.cataloginventory.dto.response.ModifierOptionResponse;
import com.smartpos.cataloginventory.dto.response.ProductDetailResponse;
import com.smartpos.cataloginventory.dto.response.ProductSummaryResponse;
import com.smartpos.cataloginventory.dto.response.ProductVariantResponse;
import com.smartpos.cataloginventory.exception.DuplicateResourceException;
import com.smartpos.cataloginventory.exception.InvalidOperationException;
import com.smartpos.cataloginventory.exception.ResourceNotFoundException;
import com.smartpos.cataloginventory.mapper.ProductMapper;
import com.smartpos.cataloginventory.repository.*;
import com.smartpos.cataloginventory.service.ProductService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ProductServiceImpl implements ProductService {

    private final ProductRepository productRepository;
    private final ProductVariantRepository productVariantRepository;
    private final CategoryRepository categoryRepository;
    private final ModifierGroupRepository modifierGroupRepository;
    private final RecipeRepository recipeRepository;
    private final ProductMapper productMapper;

    @Override
    @Transactional
    public ProductDetailResponse createProduct(ProductCreateRequest request) {
        validateUniqueFieldsOnCreate(request);

        Category category = categoryRepository.findById(request.getCategoryId())
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy danh mục với ID: " + request.getCategoryId()));

        Product product = productMapper.toEntity(request);
        product.setName(request.getName().trim());
        product.setCode(trimToNullUpper(request.getCode()));
        product.setDescription(trimToNull(request.getDescription()));
        product.setImageUrl(trimToNull(request.getImageUrl()));
        product.setCategory(category);

        // 1. Gắn các nhóm Topping/Modifier
        attachModifierGroups(product, request.getModifierGroupIds());

        // 2. Gắn danh sách biến thể Size
        if (request.getVariants() != null && !request.getVariants().isEmpty()) {
            for (ProductVariantRequest vReq : request.getVariants()) {
                validateVariantSkuOnCreate(vReq.getSku());
                ProductVariant variant = productMapper.toVariantEntity(vReq);
                variant.setSizeName(vReq.getSizeName().trim());
                if (vReq.getSku() != null) {
                    variant.setSku(vReq.getSku().trim().toUpperCase());
                }
                variant.setProduct(product);
                product.getVariants().add(variant);
            }
        }

        Product saved = productRepository.save(product);
        return productMapper.toDetailResponse(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public List<ProductSummaryResponse> getProducts(Long categoryId, Boolean activeOnly, String search) {
        String pattern = (search != null && !search.isBlank())
                ? "%" + search.trim().toLowerCase() + "%"
                : null;
        List<Product> products = productRepository.searchProducts(categoryId, activeOnly, pattern);
        return productMapper.toSummaryResponseList(products);
    }

    @Override
    @Transactional(readOnly = true)
    public ProductDetailResponse getProductById(Long id) {
        Product product = productRepository.findDetailById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy món ăn với ID: " + id));
        return productMapper.toDetailResponse(product);
    }

    @Override
    @Transactional(readOnly = true)
    public List<CategoryMenuResponse> getMenu() {
        // 1. Lấy tất cả danh mục đang hoạt động theo thứ tự hiển thị display_order
        List<Category> categories = categoryRepository.findByIsActiveTrueOrderByDisplayOrderAsc();

        // 2. Lấy toàn bộ món ăn đang kinh doanh kèm chi tiết Size và Topping (đã tối ưu truy vấn)
        List<Product> activeProducts = productRepository.findActiveMenuProducts();

        // 2b. Tải công thức BOM theo món, theo size và theo topping để tính inStock + maxServings
        List<Long> productIds = activeProducts.stream().map(Product::getId).toList();
        List<Long> variantIds = activeProducts.stream()
                .filter(p -> p.getVariants() != null)
                .flatMap(p -> p.getVariants().stream())
                .map(ProductVariant::getId)
                .toList();
        List<Long> optionIds = activeProducts.stream()
                .filter(p -> p.getModifierGroups() != null)
                .flatMap(p -> p.getModifierGroups().stream())
                .filter(g -> g.getOptions() != null)
                .flatMap(g -> g.getOptions().stream())
                .map(ModifierOption::getId)
                .distinct()
                .toList();

        Map<Long, List<Recipe>> baseRecipesByProductId = productIds.isEmpty()
                ? Collections.emptyMap()
                : recipeRepository.findBaseRecipesByProductIdsWithIngredient(productIds).stream()
                        .collect(Collectors.groupingBy(r -> r.getProduct().getId()));

        Map<Long, List<Recipe>> variantRecipesByVariantId = variantIds.isEmpty()
                ? Collections.emptyMap()
                : recipeRepository.findByVariantIdsWithIngredient(variantIds).stream()
                        .collect(Collectors.groupingBy(r -> r.getVariant().getId()));

        Map<Long, List<Recipe>> modifierRecipesByOptionId = optionIds.isEmpty()
                ? Collections.emptyMap()
                : recipeRepository.findByModifierOptionIdInWithIngredient(optionIds).stream()
                        .collect(Collectors.groupingBy(r -> r.getModifierOption().getId()));

        // 3. Gom nhóm sản phẩm theo categoryId
        Map<Long, List<Product>> productsByCategory = activeProducts.stream()
                .collect(Collectors.groupingBy(p -> p.getCategory().getId()));

        // 4. Lắp ráp cấu trúc thực đơn trả về
        return categories.stream().map(cat -> {
            List<Product> prods = productsByCategory.getOrDefault(cat.getId(), Collections.emptyList());
            List<ProductDetailResponse> productResponses = prods.stream()
                    .map(productMapper::toDetailResponse)
                    .map(resp -> {
                        if (resp.getModifierGroups() != null) {
                            List<ModifierGroupResponse> activeGroups = resp.getModifierGroups().stream()
                                    .filter(g -> Boolean.TRUE.equals(g.getIsActive()))
                                    .toList();
                            for (ModifierGroupResponse group : activeGroups) {
                                if (group.getOptions() != null) {
                                    for (ModifierOptionResponse opt : group.getOptions()) {
                                        List<Recipe> optRecipes = resolveModifierRecipesForProduct(
                                                modifierRecipesByOptionId.get(opt.getId()), resp.getId());
                                        Integer optServings = calculateMaxServings(optRecipes);
                                        opt.setInStock(optServings == null || optServings > 0);
                                    }
                                }
                            }
                            resp.setModifierGroups(activeGroups);
                        }

                        List<Recipe> baseRecipes = baseRecipesByProductId.getOrDefault(resp.getId(), Collections.emptyList());
                        Integer baseMaxServings = calculateMaxServings(baseRecipes);

                        if (resp.getVariants() != null && !resp.getVariants().isEmpty()) {
                            boolean anyVariantInStock = false;
                            boolean anyUnlimitedVariant = false;
                            int maxVariantServings = 0;

                            for (ProductVariantResponse variantResp : resp.getVariants()) {
                                List<Recipe> variantRecipes = variantRecipesByVariantId.getOrDefault(
                                        variantResp.getId(), Collections.emptyList());
                                List<Recipe> combined = new ArrayList<>(baseRecipes.size() + variantRecipes.size());
                                combined.addAll(baseRecipes);
                                combined.addAll(variantRecipes);

                                Integer vMax = calculateMaxServings(combined);
                                variantResp.setMaxServings(vMax);
                                boolean vInStock = (vMax == null || vMax > 0);
                                variantResp.setInStock(vInStock);

                                if (vInStock) {
                                    anyVariantInStock = true;
                                    if (vMax == null) {
                                        anyUnlimitedVariant = true;
                                    } else {
                                        maxVariantServings = Math.max(maxVariantServings, vMax);
                                    }
                                }
                            }
                            resp.setInStock(anyVariantInStock);
                            Integer resolvedMaxServings = null;
                            if (!anyVariantInStock) {
                                resolvedMaxServings = 0;
                            } else if (!anyUnlimitedVariant) {
                                resolvedMaxServings = maxVariantServings;
                            }
                            resp.setMaxServings(resolvedMaxServings);
                        } else {
                            resp.setMaxServings(baseMaxServings);
                            resp.setInStock(baseMaxServings == null || baseMaxServings > 0);
                        }
                        return resp;
                    })
                    .toList();

            return CategoryMenuResponse.builder()
                    .categoryId(cat.getId())
                    .categoryName(cat.getName())
                    .displayOrder(cat.getDisplayOrder())
                    .products(productResponses)
                    .build();
        }).toList();
    }

    private List<Recipe> resolveModifierRecipesForProduct(List<Recipe> allForOption, Long productId) {
        if (allForOption == null || allForOption.isEmpty()) {
            return Collections.emptyList();
        }
        List<Recipe> productSpecific = allForOption.stream()
                .filter(r -> r.getProduct() != null && r.getProduct().getId().equals(productId))
                .toList();
        if (!productSpecific.isEmpty()) {
            return productSpecific;
        }
        return allForOption.stream()
                .filter(r -> r.getProduct() == null)
                .toList();
    }

    private Integer calculateMaxServings(List<Recipe> recipes) {
        if (recipes == null || recipes.isEmpty()) {
            return null;
        }
        Integer minServings = null;
        for (Recipe recipe : recipes) {
            Ingredient ingredient = recipe.getIngredient();
            if (ingredient == null || !Boolean.TRUE.equals(ingredient.getIsActive())) {
                return 0;
            }
            BigDecimal available = ingredient.getAvailableStock();
            BigDecimal needed = recipe.getQuantityNeeded() != null ? recipe.getQuantityNeeded() : BigDecimal.ZERO;
            if (needed.compareTo(BigDecimal.ZERO) <= 0) {
                continue;
            }
            int servings = available.compareTo(BigDecimal.ZERO) <= 0
                    ? 0
                    : available.divideToIntegralValue(needed).intValue();
            minServings = (minServings == null) ? servings : Math.min(minServings, servings);
        }
        return minServings;
    }

    @Override
    @Transactional
    public ProductDetailResponse updateProduct(Long id, ProductUpdateRequest request) {
        Product product = productRepository.findDetailById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy món ăn với ID: " + id));

        validateUniqueFieldsOnUpdate(id, request);

        // Kiểm tra toàn bộ danh sách size TRƯỚC khi thay đổi bất kỳ dữ liệu nào
        VariantChanges variantChanges = validateVariantsOnUpdate(product, request.getVariants());

        if (!product.getCategory().getId().equals(request.getCategoryId())) {
            Category newCategory = categoryRepository.findById(request.getCategoryId())
                    .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy danh mục với ID: " + request.getCategoryId()));
            product.setCategory(newCategory);
        }

        productMapper.updateEntityFromDto(request, product);
        product.setName(request.getName().trim());
        product.setCode(trimToNullUpper(request.getCode()));
        product.setDescription(trimToNull(request.getDescription()));
        product.setImageUrl(trimToNull(request.getImageUrl()));

        // Cập nhật lại Modifier Groups
        attachModifierGroups(product, request.getModifierGroupIds());

        // Cập nhật Variants: giữ nguyên ID size cũ, thêm size mới, chặn xóa size đang có công thức
        applyVariantChanges(product, variantChanges);

        Product updated = productRepository.save(product);
        return productMapper.toDetailResponse(updated);
    }

    @Override
    @Transactional
    public void toggleProductStatus(Long id, Boolean isActive) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy món ăn với ID: " + id));
        product.setIsActive(isActive);
    }

    @Override
    @Transactional
    public void deleteProduct(Long id) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Không tìm thấy món ăn với ID: " + id));
        if (recipeRepository.existsByProductId(id) || recipeRepository.existsByVariantProductId(id)) {
            throw new InvalidOperationException(
                    "Không thể xóa món ăn đang có công thức định lượng. Hãy xóa công thức (gửi danh sách rỗng) trước");
        }
        productRepository.delete(product);
    }

    private void attachModifierGroups(Product product, Set<Long> groupIds) {
        if (groupIds == null || groupIds.isEmpty()) {
            product.getModifierGroups().clear();
            return;
        }
        List<ModifierGroup> groups = modifierGroupRepository.findAllById(groupIds);
        product.setModifierGroups(new HashSet<>(groups));
    }

    private void validateUniqueFieldsOnCreate(ProductCreateRequest request) {
        if (productRepository.existsByNameIgnoreCase(request.getName().trim())) {
            throw new DuplicateResourceException("Tên món ăn '" + request.getName() + "' đã tồn tại");
        }
        if (request.getCode() != null && !request.getCode().isBlank() &&
                productRepository.existsByCodeIgnoreCase(request.getCode().trim())) {
            throw new DuplicateResourceException("Mã món ăn '" + request.getCode() + "' đã tồn tại");
        }
    }

    private void validateUniqueFieldsOnUpdate(Long id, ProductUpdateRequest request) {
        if (productRepository.existsByNameIgnoreCaseAndIdNot(request.getName().trim(), id)) {
            throw new DuplicateResourceException("Tên món ăn '" + request.getName() + "' đã được sử dụng");
        }
        if (request.getCode() != null && !request.getCode().isBlank() &&
                productRepository.existsByCodeIgnoreCaseAndIdNot(request.getCode().trim(), id)) {
            throw new DuplicateResourceException("Mã món ăn '" + request.getCode() + "' đã được sử dụng");
        }
    }

    // Kết quả kiểm tra size: các size cũ được giữ lại (theo ID) và danh sách request đã chuẩn hóa
    private record VariantChanges(Map<Long, ProductVariant> existingById,
                                  Set<Long> keptIds,
                                  List<ProductVariantRequest> requests) {
    }

    private VariantChanges validateVariantsOnUpdate(Product product, List<ProductVariantRequest> requested) {
        List<ProductVariantRequest> requests = requested == null ? List.of() : requested;

        Map<Long, ProductVariant> existingById = product.getVariants().stream()
                .collect(Collectors.toMap(ProductVariant::getId, Function.identity()));

        Set<Long> keptIds = new HashSet<>();
        Set<String> seenSkus = new HashSet<>();

        for (ProductVariantRequest vReq : requests) {
            Long variantId = vReq.getId();

            if (variantId != null) {
                // ID không tồn tại hoặc thuộc món khác đều bị từ chối, không tự gắn size của món khác
                if (!existingById.containsKey(variantId)) {
                    throw new InvalidOperationException(
                            "Size ID " + variantId + " không tồn tại hoặc không thuộc món ăn này");
                }
                if (!keptIds.add(variantId)) {
                    throw new InvalidOperationException(
                            "Size ID " + variantId + " bị gửi trùng lặp trong danh sách");
                }
            }

            String sku = normalizeSku(vReq.getSku());
            if (sku != null) {
                if (!seenSkus.add(sku)) {
                    throw new DuplicateResourceException("Mã SKU '" + sku + "' bị trùng lặp trong danh sách size");
                }
                boolean taken = variantId != null
                        ? productVariantRepository.existsBySkuIgnoreCaseAndIdNot(sku, variantId)
                        : productVariantRepository.existsBySkuIgnoreCase(sku);
                if (taken) {
                    throw new DuplicateResourceException("Mã SKU biến thể '" + sku + "' đã tồn tại");
                }
            }
        }

        // Size cũ không còn trong request sẽ bị xóa: chặn nếu size đó đang có công thức
        for (ProductVariant existing : existingById.values()) {
            if (!keptIds.contains(existing.getId())
                    && recipeRepository.existsByVariantId(existing.getId())) {
                throw new InvalidOperationException(
                        "Không thể xóa size '" + existing.getSizeName()
                                + "' vì đang có công thức định lượng. Hãy xóa công thức của size này trước");
            }
        }

        return new VariantChanges(existingById, keptIds, requests);
    }

    private void applyVariantChanges(Product product, VariantChanges changes) {
        // Xóa các size không còn trong request (orphanRemoval sẽ xóa khỏi DB)
        product.getVariants().removeIf(v -> !changes.keptIds().contains(v.getId()));

        for (ProductVariantRequest vReq : changes.requests()) {
            if (vReq.getId() != null) {
                // Cập nhật tại chỗ, giữ nguyên ID
                ProductVariant variant = changes.existingById().get(vReq.getId());
                variant.setSizeName(vReq.getSizeName().trim());
                variant.setPriceAdjustment(vReq.getPriceAdjustment());
                variant.setSku(normalizeSku(vReq.getSku()));
            } else {
                ProductVariant variant = productMapper.toVariantEntity(vReq);
                variant.setSizeName(vReq.getSizeName().trim());
                variant.setSku(normalizeSku(vReq.getSku()));
                variant.setProduct(product);
                product.getVariants().add(variant);
            }
        }
    }

    private String normalizeSku(String sku) {
        if (sku == null || sku.isBlank()) return null;
        return sku.trim().toUpperCase();
    }

    private void validateVariantSkuOnCreate(String sku) {
        if (sku != null && !sku.isBlank() && productVariantRepository.existsBySkuIgnoreCase(sku.trim())) {
            throw new DuplicateResourceException("Mã SKU biến thể '" + sku + "' đã tồn tại");
        }
    }

    private String trimToNull(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        return value.trim();
    }

    private String trimToNullUpper(String value) {
        String trimmed = trimToNull(value);
        return trimmed != null ? trimmed.toUpperCase() : null;
    }
}
