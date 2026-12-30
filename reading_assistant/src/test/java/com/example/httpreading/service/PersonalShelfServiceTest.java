package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.entity.PersonalShelfFolder;
import com.example.httpreading.domain.entity.PersonalShelfItem;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.PersonalShelfFolderRepository;
import com.example.httpreading.repository.PersonalShelfItemRepository;
import com.example.httpreading.service.PersonalShelfService.AddCloudBookCommand;

@ExtendWith(MockitoExtension.class)
class PersonalShelfServiceTest {
    @Mock
    private PersonalShelfFolderRepository folderRepository;
    @Mock
    private PersonalShelfItemRepository itemRepository;
    @Mock
    private BooksRepository booksRepository;

    private PersonalShelfService service;

    @BeforeEach
    void setUp() {
        service = new PersonalShelfService(folderRepository, itemRepository, booksRepository);
    }

    @Test
    void createFolderRejectsDuplicateNameForSameUser() {
        when(folderRepository.existsByUserIdAndNameIgnoreCase(1L, "历史")).thenReturn(true);
        assertThrows(BusinessException.class, () -> service.createFolder(1L, " 历史 "));
    }

    @Test
    void deleteFolderClearsItemsFolderBeforeDeleting() {
        PersonalShelfFolder folder = new PersonalShelfFolder();
        folder.setId(9L);
        folder.setUserId(1L);
        folder.setName("科幻");
        when(folderRepository.findByIdAndUserId(9L, 1L)).thenReturn(Optional.of(folder));

        service.deleteFolder(1L, 9L);

        verify(itemRepository).clearFolderForUser(eq(1L), eq(9L), any(LocalDateTime.class));
        verify(folderRepository).delete(folder);
    }

    @Test
    void addCloudBookUpsertsIdempotentlyAndMovesToTargetFolder() {
        PersonalShelfFolder folder = new PersonalShelfFolder();
        folder.setId(3L);
        folder.setUserId(1L);
        folder.setName("必读");
        when(folderRepository.findByIdAndUserId(3L, 1L)).thenReturn(Optional.of(folder));

        Books book = new Books();
        book.setId(42L);
        book.setTitle("三体");
        book.setAuthor("刘慈欣");
        book.setSourceFormat("epub");
        book.setSourceHash("a".repeat(32));
        when(booksRepository.findById(42L)).thenReturn(Optional.of(book));
        when(itemRepository.findByUserIdAndItemKey(1L, "book:42")).thenReturn(Optional.empty());
        when(itemRepository.save(any(PersonalShelfItem.class))).thenAnswer(inv -> {
            PersonalShelfItem saved = inv.getArgument(0);
            saved.setId(100L);
            return saved;
        });

        var dto = service.addCloudBook(1L, new AddCloudBookCommand(42L, null, null, null, null, null, 3L));

        assertEquals(100L, dto.id());
        assertEquals("book:42", dto.itemKey());
        assertEquals("三体", dto.title());
        assertEquals(3L, dto.folderId());
    }

    @Test
    void moveItemAllowsMovingBackToRoot() {
        PersonalShelfItem item = new PersonalShelfItem();
        item.setId(100L);
        item.setUserId(1L);
        item.setItemKey("book:42");
        item.setTitle("三体");
        item.setFolderId(3L);
        when(itemRepository.findByIdAndUserId(100L, 1L)).thenReturn(Optional.of(item));
        when(itemRepository.save(any(PersonalShelfItem.class))).thenAnswer(inv -> inv.getArgument(0));

        var dto = service.moveItem(1L, 100L, null);

        assertNull(dto.folderId());
        assertEquals("三体", dto.title());
    }

    @Test
    void getShelfHydratesRemoteBookMetadata() {
        PersonalShelfFolder folder = new PersonalShelfFolder();
        folder.setId(1L);
        folder.setUserId(1L);
        folder.setName("技术");
        folder.setSortOrder(0);

        PersonalShelfItem item = new PersonalShelfItem();
        item.setId(10L);
        item.setUserId(1L);
        item.setItemKey("book:7");
        item.setBookId(7L);
        item.setTitle("旧标题");
        item.setFolderId(1L);

        Books book = new Books();
        book.setId(7L);
        book.setTitle("新标题");
        book.setAuthor("作者A");
        book.setSourceFormat("epub");

        when(folderRepository.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of(folder));
        when(itemRepository.findByUserIdOrderByUpdatedAtDescIdDesc(1L)).thenReturn(List.of(item));
        when(booksRepository.findAllById(List.of(7L))).thenReturn(List.of(book));

        var snapshot = service.getShelf(1L);

        assertEquals(1, snapshot.folders().size());
        assertEquals(1, snapshot.items().size());
        assertEquals("新标题", snapshot.items().get(0).title());
        assertEquals("作者A", snapshot.items().get(0).author());
    }
}
