package com.example.httpreading.api;

import java.util.List;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.service.BookCategoryManagementService;
import com.example.httpreading.service.BookCategoryManagementService.CategorySummary;
import com.example.httpreading.service.BookCategoryManagementService.ClassificationResult;
import com.example.httpreading.service.UserService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/client/categories")
@Validated
public class ClientCategoryController {
    private final BookCategoryManagementService categoryManagementService;
    private final UserService userService;

    public ClientCategoryController(
            BookCategoryManagementService categoryManagementService,
            UserService userService) {
        this.categoryManagementService = categoryManagementService;
        this.userService = userService;
    }

    @GetMapping
    public CommonResponse<CategoryListResponse> list(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(
            new CategoryListResponse(categoryManagementService.listCategoriesWithCounts()));
    }

    @PostMapping
    public CommonResponse<CategorySummary> create(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody CreateCategoryRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(
            categoryManagementService.createCategory(request.name(), request.icon(), request.sortOrder()));
    }

    @PutMapping("/{categoryId}")
    public CommonResponse<CategorySummary> update(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long categoryId,
            @Valid @RequestBody UpdateCategoryRequest request) {
        requireAdmin(userId);
        return CommonResponse.success(
            categoryManagementService.updateCategory(categoryId, request.name(), request.icon(), request.sortOrder()));
    }

    @DeleteMapping("/{categoryId}")
    public CommonResponse<Void> delete(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long categoryId) {
        requireAdmin(userId);
        categoryManagementService.deleteCategory(categoryId);
        return CommonResponse.success(null);
    }

    @PostMapping("/classify-other")
    public CommonResponse<ClassificationResult> classifyOther(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(categoryManagementService.classifyOtherCategoryBooksManually());
    }

    @PostMapping("/reclassify-all")
    public CommonResponse<ClassificationResult> reclassifyAll(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        requireAdmin(userId);
        return CommonResponse.success(categoryManagementService.reclassifyAllVisibleBooksManually());
    }

    private void requireAdmin(Long userId) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        boolean hasAdminRole = auth != null && auth.getAuthorities().stream()
            .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
        if (!hasAdminRole && (userService == null || !userService.isAdmin(userId))) {
            throw ErrorCode.FORBIDDEN.toException("仅管理员可管理云端书籍分类");
        }
    }

    public record CategoryListResponse(List<CategorySummary> categories) {}

    public record CreateCategoryRequest(
            @NotBlank @Size(max = 64) String name,
            @Size(max = 32) String icon,
            Integer sortOrder) {}

    public record UpdateCategoryRequest(
            @Size(max = 64) String name,
            @Size(max = 32) String icon,
            Integer sortOrder) {}
}
