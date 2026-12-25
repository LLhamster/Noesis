package com.example.httpreading.modules.companion.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;

import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.domain.user.Bookshelf;
import com.example.httpreading.domain.user.Reading;
import com.example.httpreading.modules.companion.domain.NoeWishlistItem;
import com.example.httpreading.modules.companion.dto.CompanionDtos.LocalBookInput;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.RecommendResponse;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistCreateRequest;
import com.example.httpreading.modules.companion.dto.CompanionDtos.WishlistItemView;
import com.example.httpreading.modules.companion.repository.NoeWishlistRepository;
import com.example.httpreading.modules.profile.repository.UserReadingBehaviorProfileRepository;
import com.example.httpreading.repository.BookCategoryRepository;
import com.example.httpreading.repository.BooksRepository;
import com.example.httpreading.repository.BookshelfRepository;
import com.example.httpreading.repository.ReadingRepository;
import com.example.httpreading.service.ModelClient;
import com.example.httpreading.service.UserService;

class NoeCompanionServiceTest {
    private BookshelfRepository bookshelfRepository;
    private BooksRepository booksRepository;
    private ReadingRepository readingRepository;
    private UserReadingBehaviorProfileRepository behaviorProfileRepository;
    private NoeWishlistRepository wishlistRepository;
    private BookCategoryRepository bookCategoryRepository;
    private ModelClient modelClient;
    private UserService userService;
    private NoeCompanionService service;
    private Clock fixedClock;

    @BeforeEach
    void setUp() {
        bookshelfRepository = mock(BookshelfRepository.class);
        booksRepository = mock(BooksRepository.class);
        readingRepository = mock(ReadingRepository.class);
        behaviorProfileRepository = mock(UserReadingBehaviorProfileRepository.class);
        wishlistRepository = mock(NoeWishlistRepository.class);
        bookCategoryRepository = mock(BookCategoryRepository.class);
        modelClient = mock(ModelClient.class);
        userService = mock(UserService.class);
        fixedClock = Clock.fixed(Instant.parse("2026-12-22T06:00:00Z"), ZoneOffset.UTC);
        service = new NoeCompanionService(
                bookshelfRepository,
                booksRepository,
                readingRepository,
                behaviorProfileRepository,
                wishlistRepository,
                bookCategoryRepository,
                modelClient,
                userService,
                fixedClock);

        when(behaviorProfileRepository.findByUserId(1L)).thenReturn(Optional.empty());
        when(bookCategoryRepository.findAllByOrderBySortOrderAscIdAsc()).thenReturn(List.of());
        when(userService.isAdmin(1L)).thenReturn(false);
    }

    @Test
    void bookshelfOnlyFiltersOutExternalHallucinations() {
        stubSingleBookshelfBook(10L, "hash-10", "乡土中国", "费孝通", 0.35, 12);
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "今天先把书架里的老熟人捡起来吧。",
                  "moodState": "witty",
                  "recommendations": [
                    {"source": "BOOKSHELF", "bookId": 10, "title": "乡土中国", "author": "费孝通", "reason": "搁置 12 天了，刚好续上。"},
                    {"source": "EXTERNAL", "bookId": null, "title": "三体", "author": "刘慈欣", "reason": "硬核科幻。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("BOOKSHELF_ONLY", "翻翻搁置的书", "", List.of(), null));

        assertEquals("witty", res.moodState());
        assertEquals(1, res.recommendations().size());
        assertEquals("BOOKSHELF", res.recommendations().get(0).source());
        assertEquals(10L, res.recommendations().get(0).bookId());
        assertEquals("hash-10", res.recommendations().get(0).bookHash());
        assertEquals("搁置 12 天", res.recommendations().get(0).statusBadge());
    }

    @Test
    void discoverExternalExcludesBooksAlreadyOnBookshelf() {
        stubSingleBookshelfBook(10L, "hash-10", "乡土中国", "费孝通", 0.10, 2);
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "跳出书架，给你挑本新鲜的。",
                  "moodState": "reading",
                  "recommendations": [
                    {"source": "EXTERNAL", "bookId": null, "title": "乡土中国", "author": "费孝通", "reason": "重复书。"},
                    {"source": "EXTERNAL", "bookId": null, "title": "江村经济", "author": "费孝通", "reason": "田野调查经典。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("DISCOVER_EXTERNAL", "", "想看社会学田野调查", List.of(), null));

        assertEquals(1, res.recommendations().size());
        assertEquals("EXTERNAL", res.recommendations().get(0).source());
        assertNull(res.recommendations().get(0).bookId());
        assertEquals("江村经济", res.recommendations().get(0).title());
        assertEquals("书架外发现", res.recommendations().get(0).statusBadge());
    }

    @Test
    void smartModeCombinesBookshelfAndExternal() {
        stubSingleBookshelfBook(10L, "hash-10", "乡土中国", "费孝通", 0.25, 3);
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "书架里有一本很搭，顺手再补本站外的。",
                  "moodState": "witty",
                  "recommendations": [
                    {"source": "BOOKSHELF", "bookId": 10, "title": "乡土中国", "author": "费孝通", "reason": "短小精悍。"},
                    {"source": "EXTERNAL", "bookId": null, "title": "置身事内", "author": "兰小欢", "reason": "节奏清晰好读。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("SMART", "想看点轻松的", "现实观察类", List.of(), null));

        assertEquals(2, res.recommendations().size());
        assertEquals("BOOKSHELF", res.recommendations().get(0).source());
        assertEquals("EXTERNAL", res.recommendations().get(1).source());
    }

    @Test
    void fallsBackGracefullyWhenModelFails() {
        stubSingleBookshelfBook(10L, "hash-10", "乡土中国", "费孝通", 0.20, 10);
        when(modelClient.chat(anyString(), any())).thenThrow(new RuntimeException("timeout"));

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("SMART", "", "随便看看", List.of(), null));

        assertNotNull(res.reply());
        assertEquals(1, res.recommendations().size());
        assertEquals(10L, res.recommendations().get(0).bookId());
    }

    @Test
    void wishlistAddIsIdempotentAndDeleteRespectsUser() {
        NoeWishlistItem saved = new NoeWishlistItem();
        saved.setId(99L);
        saved.setUserId(1L);
        saved.setTitle("置身事内");
        saved.setAuthor("兰小欢");
        saved.setReason("好读");
        saved.setCreatedAt(LocalDateTime.now(fixedClock));

        when(wishlistRepository.findByUserIdAndTitleIgnoreCase(1L, "置身事内"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(saved));
        when(wishlistRepository.save(any(NoeWishlistItem.class))).thenReturn(saved);

        WishlistItemView first = service.addWishlist(
                1L, new WishlistCreateRequest("置身事内", "兰小欢", "好读"));
        WishlistItemView second = service.addWishlist(
                1L, new WishlistCreateRequest("置身事内", "兰小欢", "好读"));

        assertEquals(99L, first.id());
        assertEquals(99L, second.id());
        assertTrue(first.title().equals("置身事内"));

        when(wishlistRepository.findByIdAndUserId(99L, 1L)).thenReturn(Optional.of(saved));
        service.deleteWishlist(1L, 99L);
        verify(wishlistRepository).delete(saved);
    }

    @Test
    void loadsAdminCloudLibraryBooksEvenWhenBookshelfTableEmpty() {
        when(bookshelfRepository.findByUserId(1L)).thenReturn(List.of());
        when(readingRepository.findByUserId(1L)).thenReturn(List.of());
        when(userService.isAdmin(1L)).thenReturn(true);

        Books cloudBook = new Books();
        cloudBook.setId(88L);
        cloudBook.setSourceHash("cloud-hash-88");
        cloudBook.setTitle("白色巨塔");
        cloudBook.setAuthor("山崎丰子");
        when(booksRepository.findVisibleAdminBooks(eq(null), eq(false), eq(null), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(cloudBook)));
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "云端书库里这本很稳。",
                  "moodState": "reading",
                  "recommendations": [
                    {"source": "BOOKSHELF", "bookId": 88, "title": "白色巨塔", "author": "山崎丰子", "reason": "节奏紧凑的经典。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("BOOKSHELF_ONLY", "", "有意思的小说", List.of(), null));

        assertEquals(1, res.recommendations().size());
        assertEquals(88L, res.recommendations().get(0).bookId());
        assertEquals("cloud-hash-88", res.recommendations().get(0).bookHash());
    }

    @Test
    void mergesClientLocalBooksAndPreservesHash() {
        when(bookshelfRepository.findByUserId(1L)).thenReturn(List.of());
        when(readingRepository.findByUserId(1L)).thenReturn(List.of());
        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "你本地书架这本很不错。",
                  "moodState": "reading",
                  "recommendations": [
                    {"source": "BOOKSHELF", "bookId": null, "title": "本地私藏书", "author": "某作者", "reason": "本地导入的宝藏书。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L,
                new RecommendRequest(
                        "BOOKSHELF_ONLY",
                        "",
                        "想看私藏书",
                        List.of(),
                        List.of(new LocalBookInput("local-md5-hash", "本地私藏书", "某作者", 20, 3L))));

        assertEquals(1, res.recommendations().size());
        assertEquals("BOOKSHELF", res.recommendations().get(0).source());
        assertEquals("local-md5-hash", res.recommendations().get(0).bookHash());
    }

    @Test
    void adminPrefersDownloadableCloudBookOverOrphanReadingRowAndInheritsProgress() {
        when(userService.isAdmin(1L)).thenReturn(true);
        when(bookshelfRepository.findByUserId(1L)).thenReturn(List.of());

        Reading orphanReading = new Reading();
        orphanReading.setUserId(1L);
        orphanReading.setBookId(10L);
        orphanReading.setMaxProgressRatio(0.42);
        orphanReading.setUpdatedAt(LocalDateTime.now(fixedClock).minusDays(9));
        when(readingRepository.findByUserId(1L)).thenReturn(List.of(orphanReading));

        Books orphanBook = new Books();
        orphanBook.setId(10L);
        orphanBook.setTitle("置身事内");
        orphanBook.setAuthor("兰小欢");
        when(booksRepository.findAllById(anyCollection())).thenReturn(List.of(orphanBook));

        Books downloadableBook = new Books();
        downloadableBook.setId(205L);
        downloadableBook.setTitle("置身事内");
        downloadableBook.setAuthor("兰小欢");
        downloadableBook.setSourceFilePath("books/205/source/original.epub");
        downloadableBook.setSourceFormat("epub");
        downloadableBook.setCloudDrivePath("/Readest/books/0123456789abcdef0123456789abcdef/book.epub");
        when(booksRepository.findVisibleAdminBooks(eq(null), eq(false), eq(null), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(downloadableBook)));

        when(modelClient.chat(anyString(), any())).thenReturn("""
                {
                  "reply": "这本刚好接着看。",
                  "moodState": "reading",
                  "recommendations": [
                    {"source": "BOOKSHELF", "bookId": 999, "title": "《置身事内》", "author": "兰小欢", "reason": "把经济逻辑讲透了。"}
                  ]
                }
                """);

        RecommendResponse res = service.recommend(
                1L, new RecommendRequest("BOOKSHELF_ONLY", "", "经济", List.of(), null));

        assertEquals(1, res.recommendations().size());
        assertEquals(205L, res.recommendations().get(0).bookId());
        assertEquals("搁置 9 天", res.recommendations().get(0).statusBadge());
        assertEquals("/Readest/books/0123456789abcdef0123456789abcdef/book.epub",
                res.recommendations().get(0).cloudDrivePath());
        assertEquals("epub", res.recommendations().get(0).format());
    }

    private void stubSingleBookshelfBook(
            Long bookId, String hash, String title, String author, double ratio, long idleDays) {
        Bookshelf shelf = new Bookshelf();
        shelf.setUserId(1L);
        shelf.setBookId(bookId);
        when(bookshelfRepository.findByUserId(1L)).thenReturn(List.of(shelf));

        Books book = new Books();
        book.setId(bookId);
        book.setSourceHash(hash);
        book.setTitle(title);
        book.setAuthor(author);
        when(booksRepository.findAllById(anyCollection())).thenReturn(List.of(book));

        Reading reading = new Reading();
        reading.setUserId(1L);
        reading.setBookId(bookId);
        reading.setMaxProgressRatio(ratio);
        reading.setUpdatedAt(LocalDateTime.now(fixedClock).minusDays(idleDays));
        when(readingRepository.findByUserId(1L)).thenReturn(List.of(reading));
    }
}
