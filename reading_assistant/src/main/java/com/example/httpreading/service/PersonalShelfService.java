package com.example.httpreading.service;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.entity.PersonalShelfFolder;
import com.example.httpreading.domain.entity.PersonalShelfItem;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.PersonalShelfFolderRepository;
import com.example.httpreading.repository.PersonalShelfItemRepository;

@Service
public class PersonalShelfService {
    private static final int MAX_FOLDER_NAME_LENGTH = 64;

    private final PersonalShelfFolderRepository folderRepository;
    private final PersonalShelfItemRepository itemRepository;
    private final BooksRepository booksRepository;

    public PersonalShelfService(
            PersonalShelfFolderRepository folderRepository,
            PersonalShelfItemRepository itemRepository,
            BooksRepository booksRepository) {
        this.folderRepository = folderRepository;
        this.itemRepository = itemRepository;
        this.booksRepository = booksRepository;
    }

    public PersonalShelfSnapshot getShelf(Long userId) {
        List<PersonalShelfFolder> folders = folderRepository.findByUserIdOrderBySortOrderAscIdAsc(userId);
        List<PersonalShelfItem> items = itemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(userId);

        List<Long> bookIds = items.stream()
                .map(PersonalShelfItem::getBookId)
                .filter(Objects::nonNull)
                .distinct()
                .toList();
        Map<Long, Books> booksById = new HashMap<>();
        if (!bookIds.isEmpty()) {
            for (Books book : booksRepository.findAllById(bookIds)) {
                booksById.put(book.getId(), book);
            }
        }

        List<FolderDto> folderDtos = folders.stream()
                .map(this::toFolderDto)
                .toList();
        List<ItemDto> itemDtos = items.stream()
                .map(item -> toItemDto(item, item.getBookId() != null ? booksById.get(item.getBookId()) : null))
                .toList();
        return new PersonalShelfSnapshot(folderDtos, itemDtos);
    }

    @Transactional
    public FolderDto createFolder(Long userId, String rawName) {
        String name = normalizeFolderName(rawName);
        if (folderRepository.existsByUserIdAndNameIgnoreCase(userId, name)) {
            throw ErrorCode.BAD_REQUEST.toException("已存在同名文件夹");
        }
        List<PersonalShelfFolder> existing = folderRepository.findByUserIdOrderBySortOrderAscIdAsc(userId);
        int nextOrder = existing.isEmpty()
                ? 0
                : existing.get(existing.size() - 1).getSortOrder() + 1;
        LocalDateTime now = LocalDateTime.now();
        PersonalShelfFolder folder = new PersonalShelfFolder();
        folder.setUserId(userId);
        folder.setName(name);
        folder.setSortOrder(nextOrder);
        folder.setCreatedAt(now);
        folder.setUpdatedAt(now);
        return toFolderDto(folderRepository.save(folder));
    }

    @Transactional
    public FolderDto renameFolder(Long userId, Long folderId, String rawName) {
        String name = normalizeFolderName(rawName);
        PersonalShelfFolder folder = folderRepository.findByIdAndUserId(folderId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("文件夹不存在"));
        if (folderRepository.existsByUserIdAndNameIgnoreCaseAndIdNot(userId, name, folderId)) {
            throw ErrorCode.BAD_REQUEST.toException("已存在同名文件夹");
        }
        folder.setName(name);
        folder.setUpdatedAt(LocalDateTime.now());
        return toFolderDto(folderRepository.save(folder));
    }

    @Transactional
    public void deleteFolder(Long userId, Long folderId) {
        PersonalShelfFolder folder = folderRepository.findByIdAndUserId(folderId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("文件夹不存在"));
        itemRepository.clearFolderForUser(userId, folderId, LocalDateTime.now());
        folderRepository.delete(folder);
    }

    @Transactional
    public ItemDto addCloudBook(Long userId, AddCloudBookCommand cmd) {
        if (cmd.folderId() != null) {
            assertFolderOwned(userId, cmd.folderId());
        }

        Books remoteBook = cmd.bookId() != null
                ? booksRepository.findById(cmd.bookId()).orElse(null)
                : null;
        if (cmd.bookId() != null && remoteBook == null
                && isBlank(cmd.sourceHash()) && isBlank(cmd.cloudDrivePath())) {
            throw ErrorCode.BOOK_NOT_FOUND.toException("云端书籍不存在");
        }

        String itemKey = buildItemKey(cmd.bookId(), cmd.sourceHash(), cmd.cloudDrivePath());
        LocalDateTime now = LocalDateTime.now();

        PersonalShelfItem item = itemRepository.findByUserIdAndItemKey(userId, itemKey)
                .orElseGet(() -> {
                    PersonalShelfItem created = new PersonalShelfItem();
                    created.setUserId(userId);
                    created.setItemKey(itemKey);
                    created.setCreatedAt(now);
                    return created;
                });

        item.setBookId(cmd.bookId());
        item.setSourceHash(firstNonBlank(cmd.sourceHash(), remoteBook != null ? remoteBook.getSourceHash() : null));
        item.setCloudDrivePath(firstNonBlank(cmd.cloudDrivePath(), remoteBook != null ? remoteBook.getCloudDrivePath() : null));
        item.setTitle(firstNonBlank(
                cmd.title(),
                remoteBook != null ? remoteBook.getTitle() : null,
                "未命名书籍"));
        item.setAuthor(firstNonBlank(cmd.author(), remoteBook != null ? remoteBook.getAuthor() : null));
        item.setFormat(normalizeFormat(firstNonBlank(
                cmd.format(),
                remoteBook != null ? remoteBook.getSourceFormat() : null,
                "epub")));
        item.setFolderId(cmd.folderId());
        item.setUpdatedAt(now);

        PersonalShelfItem saved = itemRepository.save(item);
        return toItemDto(saved, remoteBook);
    }

    @Transactional
    public ItemDto moveItem(Long userId, Long itemId, Long folderId) {
        if (folderId != null) {
            assertFolderOwned(userId, folderId);
        }
        PersonalShelfItem item = itemRepository.findByIdAndUserId(itemId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书架条目不存在"));
        item.setFolderId(folderId);
        item.setUpdatedAt(LocalDateTime.now());
        PersonalShelfItem saved = itemRepository.save(item);
        Books remoteBook = saved.getBookId() != null
                ? booksRepository.findById(saved.getBookId()).orElse(null)
                : null;
        return toItemDto(saved, remoteBook);
    }

    @Transactional
    public void removeItem(Long userId, Long itemId) {
        PersonalShelfItem item = itemRepository.findByIdAndUserId(itemId, userId)
                .orElseThrow(() -> ErrorCode.RESOURCE_NOT_FOUND.toException("书架条目不存在"));
        itemRepository.delete(item);
    }

    private void assertFolderOwned(Long userId, Long folderId) {
        if (folderRepository.findByIdAndUserId(folderId, userId).isEmpty()) {
            throw ErrorCode.RESOURCE_NOT_FOUND.toException("目标文件夹不存在");
        }
    }

    private String normalizeFolderName(String rawName) {
        if (rawName == null || rawName.isBlank()) {
            throw ErrorCode.BAD_REQUEST.toException("文件夹名称不能为空");
        }
        String trimmed = rawName.trim();
        if (trimmed.length() > MAX_FOLDER_NAME_LENGTH) {
            throw ErrorCode.BAD_REQUEST.toException("文件夹名称不能超过 64 个字符");
        }
        if (trimmed.contains("/")) {
            throw ErrorCode.BAD_REQUEST.toException("文件夹名称不能包含斜杠");
        }
        return trimmed;
    }

    private String buildItemKey(Long bookId, String sourceHash, String cloudDrivePath) {
        if (bookId != null && bookId > 0) {
            return "book:" + bookId;
        }
        if (!isBlank(sourceHash)) {
            return "hash:" + sourceHash.trim().toLowerCase();
        }
        if (!isBlank(cloudDrivePath)) {
            return "path:" + cloudDrivePath.trim();
        }
        throw ErrorCode.BAD_REQUEST.toException("缺少云端书籍标识");
    }

    private String normalizeFormat(String format) {
        if (format != null && format.trim().equalsIgnoreCase("pdf")) {
            return "pdf";
        }
        return "epub";
    }

    private boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private String firstNonBlank(String... candidates) {
        for (String candidate : candidates) {
            if (candidate != null && !candidate.isBlank()) {
                return candidate.trim();
            }
        }
        return null;
    }

    private FolderDto toFolderDto(PersonalShelfFolder folder) {
        return new FolderDto(
                folder.getId(),
                folder.getName(),
                folder.getSortOrder(),
                folder.getCreatedAt(),
                folder.getUpdatedAt());
    }

    private ItemDto toItemDto(PersonalShelfItem item, Books remoteBook) {
        String title = firstNonBlank(
                remoteBook != null ? remoteBook.getTitle() : null,
                item.getTitle(),
                "未命名书籍");
        String author = firstNonBlank(
                remoteBook != null ? remoteBook.getAuthor() : null,
                item.getAuthor());
        String sourceHash = firstNonBlank(
                item.getSourceHash(),
                remoteBook != null ? remoteBook.getSourceHash() : null);
        String cloudDrivePath = firstNonBlank(
                item.getCloudDrivePath(),
                remoteBook != null ? remoteBook.getCloudDrivePath() : null);
        String format = normalizeFormat(firstNonBlank(
                item.getFormat(),
                remoteBook != null ? remoteBook.getSourceFormat() : null,
                "epub"));
        return new ItemDto(
                item.getId(),
                item.getItemKey(),
                item.getBookId(),
                sourceHash,
                cloudDrivePath,
                title,
                author,
                format,
                item.getFolderId(),
                item.getCreatedAt(),
                item.getUpdatedAt());
    }

    public record AddCloudBookCommand(
            Long bookId,
            String sourceHash,
            String cloudDrivePath,
            String title,
            String author,
            String format,
            Long folderId) {}

    public record FolderDto(
            Long id,
            String name,
            Integer sortOrder,
            LocalDateTime createdAt,
            LocalDateTime updatedAt) {}

    public record ItemDto(
            Long id,
            String itemKey,
            Long bookId,
            String sourceHash,
            String cloudDrivePath,
            String title,
            String author,
            String format,
            Long folderId,
            LocalDateTime createdAt,
            LocalDateTime updatedAt) {}

    public record PersonalShelfSnapshot(
            List<FolderDto> folders,
            List<ItemDto> items) {}
}
