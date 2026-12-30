package com.example.httpreading.api;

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
import com.example.httpreading.service.PersonalShelfService;
import com.example.httpreading.service.PersonalShelfService.AddCloudBookCommand;
import com.example.httpreading.service.PersonalShelfService.FolderDto;
import com.example.httpreading.service.PersonalShelfService.ItemDto;
import com.example.httpreading.service.PersonalShelfService.PersonalShelfSnapshot;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api/client/personal-shelf")
@Validated
public class ClientPersonalShelfController {
    private final PersonalShelfService personalShelfService;

    public ClientPersonalShelfController(PersonalShelfService personalShelfService) {
        this.personalShelfService = personalShelfService;
    }

    @GetMapping
    public CommonResponse<PersonalShelfSnapshot> getShelf(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId) {
        return CommonResponse.success(personalShelfService.getShelf(userId));
    }

    @PostMapping("/folders")
    public CommonResponse<FolderDto> createFolder(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody FolderNameRequest request) {
        return CommonResponse.success(personalShelfService.createFolder(userId, request.name()));
    }

    @PutMapping("/folders/{folderId}")
    public CommonResponse<FolderDto> renameFolder(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long folderId,
            @Valid @RequestBody FolderNameRequest request) {
        return CommonResponse.success(personalShelfService.renameFolder(userId, folderId, request.name()));
    }

    @DeleteMapping("/folders/{folderId}")
    public CommonResponse<Void> deleteFolder(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long folderId) {
        personalShelfService.deleteFolder(userId, folderId);
        return CommonResponse.success(null);
    }

    @PostMapping("/items")
    public CommonResponse<ItemDto> addCloudBook(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @Valid @RequestBody AddCloudBookRequest request) {
        return CommonResponse.success(
                personalShelfService.addCloudBook(
                        userId,
                        new AddCloudBookCommand(
                                request.bookId(),
                                request.sourceHash(),
                                request.cloudDrivePath(),
                                request.title(),
                                request.author(),
                                request.format(),
                                request.folderId())));
    }

    @PutMapping("/items/{itemId}/folder")
    public CommonResponse<ItemDto> moveItem(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long itemId,
            @RequestBody MoveItemRequest request) {
        return CommonResponse.success(personalShelfService.moveItem(userId, itemId, request.folderId()));
    }

    @DeleteMapping("/items/{itemId}")
    public CommonResponse<Void> removeItem(
            @RequestAttribute(JwtAuthFilter.ATTR_USER_ID) Long userId,
            @PathVariable @Positive Long itemId) {
        personalShelfService.removeItem(userId, itemId);
        return CommonResponse.success(null);
    }

    public record FolderNameRequest(@NotBlank @Size(max = 64) String name) {}

    public record AddCloudBookRequest(
            Long bookId,
            @Size(max = 64) String sourceHash,
            @Size(max = 512) String cloudDrivePath,
            @Size(max = 255) String title,
            @Size(max = 255) String author,
            @Size(max = 16) String format,
            Long folderId) {}

    public record MoveItemRequest(Long folderId) {}
}
