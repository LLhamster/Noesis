package com.example.httpreading.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.BooksService;

class ClientLibraryControllerTest {
    @Test
    void listsCloudBooksImportedByAnotherAccount() {
        BooksService service = org.mockito.Mockito.mock(BooksService.class);
        Books book = new Books();
        book.setId(8L);
        book.setTitle("Shared EPUB");
        book.setSourceFormat("epub");
        book.setCloudOwnerId(1L);
        book.setCloudDrivePath("/Readest/books/shared/book.epub");
        book.setParseStatus("READY");
        when(service.requestBooks(null, null, 0, 20, "updatedAt", "desc"))
            .thenReturn(new PageImpl<>(List.of(book)));
        var result = new ClientLibraryController(service, null, null).list(0, 2L);
        assertThat(result.getData().books()).hasSize(1);
        assertThat(result.getData().books().get(0).indexReady()).isTrue();
    }

    @Test
    void listsOnlyDownloadableBookMetadataWithoutServerPaths() {
        BooksService service = org.mockito.Mockito.mock(BooksService.class);
        Books book = new Books();
        book.setId(3L);
        book.setTitle("Example");
        book.setAuthor("Writer");
        book.setSourceFormat("epub");
        book.setSourceFilePath("/private/server/book.epub");
        Books unavailable = new Books();
        unavailable.setId(4L);
        when(service.requestBooks(null, null, 0, 20, "updatedAt", "desc"))
            .thenReturn(new PageImpl<>(List.of(book, unavailable)));

        var result = new ClientLibraryController(service, null, null).list(0, 1L);

        assertThat(result.getData().books()).hasSize(1);
        assertThat(result.getData().books().get(0).title()).isEqualTo("Example");
        assertThat(result.getData().books().get(0).toString()).doesNotContain("/private/server");
    }

    @Test
    void marksBooksWithExistingUserReadingProgress() {
        BooksService service = org.mockito.Mockito.mock(BooksService.class);
        ReadingRepository readingRepo = org.mockito.Mockito.mock(ReadingRepository.class);
        Books readingBook = new Books();
        readingBook.setId(10L);
        readingBook.setTitle("In Progress");
        readingBook.setSourceFormat("epub");
        readingBook.setCloudDrivePath("/Readest/books/a/book.epub");
        Books unreadBook = new Books();
        unreadBook.setId(11L);
        unreadBook.setTitle("Unread");
        unreadBook.setSourceFormat("epub");
        unreadBook.setCloudDrivePath("/Readest/books/b/book.epub");

        Reading progress = new Reading();
        progress.setBookId(10L);
        progress.setUserId(5L);
        progress.setChapterIndex(3);
        progress.setOffset(0);

        when(service.requestBooks(null, null, 0, 20, "updatedAt", "desc"))
            .thenReturn(new PageImpl<>(List.of(readingBook, unreadBook)));
        when(readingRepo.findByUserIdAndBookIdIn(5L, List.of(10L, 11L)))
            .thenReturn(List.of(progress));

        var result = new ClientLibraryController(service, null, null, readingRepo).list(0, 5L);

        assertThat(result.getData().books()).hasSize(2);
        assertThat(result.getData().books().get(0).hasProgress()).isTrue();
        assertThat(result.getData().books().get(1).hasProgress()).isFalse();
    }
}
