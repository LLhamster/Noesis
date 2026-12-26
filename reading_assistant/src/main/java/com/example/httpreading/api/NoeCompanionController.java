package com.example.httpreading.api;

import java.util.List;

import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.common.security.JwtAuthFilter;
import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRecapResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.ReaderRescueResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistCreateRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistItemView;
import com.example.httpreading.modules.companion.service.NoeCompanionService;
import com.example.httpreading.modules.companion.service.NoeReaderCompanionService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;

@RestController
@RequestMapping("/api/client/companion")
@Validated
public class NoeCompanionController {
    private final NoeCompanionService companionService;
    private final NoeReaderCompanionService readerCompanionService;

    public NoeCompanionController(
            NoeCompanionService companionService,
            NoeReaderCompanionService readerCompanionService) {
        this.companionService = companionService;
        this.readerCompanionService = readerCompanionService;
    }

    @PostMapping("/recommend")
    public CommonResponse<RecommendResponse> recommend(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody(required = false) RecommendRequest request) {
        return CommonResponse.success(companionService.recommend(userId, request));
    }

    @PostMapping("/reader/recap")
    public CommonResponse<ReaderRecapResponse> readerRecap(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody(required = false) ReaderRecapRequest request) {
        return CommonResponse.success(readerCompanionService.recap(userId, request));
    }

    @PostMapping("/reader/rescue")
    public CommonResponse<ReaderRescueResponse> readerRescue(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody(required = false) ReaderRescueRequest request) {
        return CommonResponse.success(readerCompanionService.rescue(userId, request));
    }

    @GetMapping("/wishlist")
    public CommonResponse<List<WishlistItemView>> listWishlist(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        return CommonResponse.success(companionService.listWishlist(userId));
    }

    @PostMapping("/wishlist")
    public CommonResponse<WishlistItemView> addWishlist(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody WishlistCreateRequest request) {
        return CommonResponse.success(companionService.addWishlist(userId, request));
    }

    @DeleteMapping("/wishlist/{itemId}")
    public CommonResponse<Void> deleteWishlist(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long itemId) {
        companionService.deleteWishlist(userId, itemId);
        return CommonResponse.success(null);
    }
}
