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
import com.example.httpreading.service.UserService;

class ClientLibraryControllerTest {
    @Test
    void listsCloudBooksOnlyForAdminUsers() {
        BooksService service = org.mockito.Mockito.mock(BooksService.class);
        UserService userService = org.mockito.Mockito.mock(UserService.class);
        Books book = new Books();
        book.setId(8L);
        book.setTitle("Shared EPUB");
        book.setSourceFormat("epub");
        book.setSourceFilePath("books/8/source/original.epub");
        book.setParseStatus("READY");
        when(service.requestBooks(null, null, 0, 20, "updatedAt", "desc"))
            .thenReturn(new PageImpl<>(List.of(book)));
        when(userService.isAdmin(1L)).thenReturn(true);
        when(userService.isAdmin(2L)).thenReturn(false);

        var adminResult = new ClientLibraryController(service, null, null, null, userService).list(0, 1L);
        assertThat(adminResult.getData().books()).hasSize(1);
        assertThat(adminResult.getData().books().get(0).indexReady()).isTrue();

        var userResult = new ClientLibraryController(service, null, null, null, userService).list(0, 2L);
        assertThat(userResult.getData().books()).isEmpty();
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
        UserService userService = org.mockito.Mockito.mock(UserService.class);
        when(userService.isAdmin(1L)).thenReturn(true);

        var result = new ClientLibraryController(service, null, null, null, userService).list(0, 1L);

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
        readingBook.setSourceFilePath("books/10/source/original.epub");
        Books unreadBook = new Books();
        unreadBook.setId(11L);
        unreadBook.setTitle("Unread");
        unreadBook.setSourceFormat("epub");
        unreadBook.setSourceFilePath("books/11/source/original.epub");

        Reading progress = new Reading();
        progress.setBookId(10L);
        progress.setUserId(5L);
        progress.setChapterIndex(3);
        progress.setOffset(0);

        when(service.requestBooks(null, null, 0, 20, "updatedAt", "desc"))
            .thenReturn(new PageImpl<>(List.of(readingBook, unreadBook)));
        when(readingRepo.findByUserIdAndBookIdIn(5L, List.of(10L, 11L)))
            .thenReturn(List.of(progress));
        UserService userService = org.mockito.Mockito.mock(UserService.class);
        when(userService.isAdmin(5L)).thenReturn(true);

        var result = new ClientLibraryController(service, null, null, readingRepo, userService).list(0, 5L);

        assertThat(result.getData().books()).hasSize(2);
        assertThat(result.getData().books().get(0).hasProgress()).isTrue();
        assertThat(result.getData().books().get(1).hasProgress()).isFalse();
    }

    @Test
    void defaultsListPageSizeTo200ForLegacyClientBookResolution() throws Exception {
        var method = ClientLibraryController.class.getMethod(
                "list", int.class, int.class, Long.class, String.class, String.class, String.class, Long.class);
        var pageSizeParam = method.getParameters()[1];
        var requestParam = pageSizeParam.getAnnotation(org.springframework.web.bind.annotation.RequestParam.class);
        var maxConstraint = pageSizeParam.getAnnotation(jakarta.validation.constraints.Max.class);

        assertThat(requestParam).isNotNull();
        assertThat(requestParam.defaultValue()).isEqualTo("200");
        assertThat(maxConstraint).isNotNull();
        assertThat(maxConstraint.value()).isEqualTo(200L);
    }
}
