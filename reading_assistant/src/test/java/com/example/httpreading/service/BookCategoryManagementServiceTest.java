package com.example.httpreading.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.example.httpreading.common.web.BusinessException;
import com.example.httpreading.domain.entity.BookCategory;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BookCategoryRepository;
import com.example.httpreading.repository.BooksRepository;
import com.fasterxml.jackson.databind.ObjectMapper;

class BookCategoryManagementServiceTest {
    private BookCategoryRepository categoryRepository;
    private BooksRepository booksRepository;
    private ModelClient modelClient;
    private BookCategoryManagementService service;

    @BeforeEach
    void setUp() {
        categoryRepository = mock(BookCategoryRepository.class);
        booksRepository = mock(BooksRepository.class);
        modelClient = mock(ModelClient.class);
        service = new BookCategoryManagementService(
            categoryRepository, booksRepository, modelClient, new ObjectMapper());
    }

    @Test
    void classifyOtherCategoryBooksManuallyParsesAiJsonAndUpdatesBooks() {
        BookCategory tech = category(1L, "技术", "code", 10, false);
        BookCategory history = category(2L, "历史", "history", 30, false);
        BookCategory other = category(10L, "其他", "folder", 999, true);

        when(categoryRepository.findAllByOrderBySortOrderAscIdAsc())
            .thenReturn(List.of(tech, history, other));
        when(categoryRepository.findBySystemDefaultTrue()).thenReturn(Optional.of(other));

        Books b1 = book(101L, "深入理解计算机系统", other.getId());
        Books b2 = book(102L, "万历十五年", other.getId());
        Books b3 = book(103L, "神秘杂记", other.getId());
        when(booksRepository.findOtherCategoryBooksForManualClassify(10L))
            .thenReturn(List.of(b1, b2, b3));
        when(modelClient.chat(anyString()))
            .thenReturn("```json\n{\"101\": \"技术\", \"102\": \"历史\", \"103\": \"其他\"}\n```");

        var result = service.classifyOtherCategoryBooksManually();

        assertThat(result.totalCandidates()).isEqualTo(3);
        assertThat(result.classifiedCount()).isEqualTo(3);
        assertThat(result.movedCount()).isEqualTo(2);
        assertThat(result.failedCount()).isZero();
        assertThat(b1.getCategoryId()).isEqualTo(1L);
        assertThat(b1.getCategorySource()).isEqualTo(BookCategoryManagementService.SOURCE_AI);
        assertThat(b2.getCategoryId()).isEqualTo(2L);
        assertThat(b3.getCategoryId()).isEqualTo(10L);
        assertThat(b3.getCategorySource()).isEqualTo(BookCategoryManagementService.SOURCE_AI);
        verify(booksRepository).saveAll(anyList());
    }

    @Test
    void assignNewBookToOtherDoesNotTriggerAiWhenPendingNotExceedingTen() {
        BookCategory other = category(10L, "其他", "folder", 999, true);
        when(categoryRepository.findAllByOrderBySortOrderAscIdAsc()).thenReturn(List.of(other));
        when(categoryRepository.findBySystemDefaultTrue()).thenReturn(Optional.of(other));

        List<Books> tenBooks = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            tenBooks.add(book((long) i, "Book " + i, 10L));
        }
        when(booksRepository.findPendingOtherCategoryBooks(10L)).thenReturn(tenBooks);

        Books newBook = book(11L, "New Book", null);
        service.assignNewBookToOtherAndMaybeClassifyAsync(newBook);

        assertThat(newBook.getCategoryId()).isEqualTo(10L);
        assertThat(newBook.getCategorySource()).isEqualTo(BookCategoryManagementService.SOURCE_DEFAULT);
        verify(booksRepository).save(newBook);
        verify(modelClient, never()).chat(anyString());
    }

    @Test
    void deleteCategoryRejectsSystemOtherAndReassignsCustomCategoryBooks() {
        BookCategory other = category(10L, "其他", "folder", 999, true);
        BookCategory custom = category(5L, "科幻", "sparkles", 50, false);
        when(categoryRepository.findAllByOrderBySortOrderAscIdAsc()).thenReturn(List.of(custom, other));
        when(categoryRepository.findBySystemDefaultTrue()).thenReturn(Optional.of(other));
        when(categoryRepository.findById(10L)).thenReturn(Optional.of(other));
        when(categoryRepository.findById(5L)).thenReturn(Optional.of(custom));

        assertThatThrownBy(() -> service.deleteCategory(10L))
            .isInstanceOf(BusinessException.class);

        service.deleteCategory(5L);
        verify(booksRepository).reassignCategory(org.mockito.ArgumentMatchers.eq(5L),
            org.mockito.ArgumentMatchers.eq(10L), any());
        verify(categoryRepository).delete(custom);
    }

    @Test
    void ensureOtherCategoryMigratesLegacyEnglishAndSeedsNewDefaults() {
        BookCategory tech = category(1L, "技术", "code", 10, false);
        BookCategory growth = category(8L, "职业成长", "briefcase", 80, false);
        BookCategory english = category(9L, "英语", "language", 90, false);
        BookCategory other = category(10L, "其他", "folder", 999, true);

        when(categoryRepository.findAllByOrderBySortOrderAscIdAsc())
            .thenReturn(List.of(tech, growth, english, other));
        when(categoryRepository.findBySystemDefaultTrue()).thenReturn(Optional.of(other));
        when(categoryRepository.save(any(BookCategory.class))).thenAnswer(inv -> inv.getArgument(0));

        BookCategory result = service.ensureOtherCategory();

        assertThat(result).isSameAs(other);
        assertThat(tech.getName()).isEqualTo("计算机与科技");
        assertThat(growth.getName()).isEqualTo("个人成长");
        verify(booksRepository).reassignCategory(org.mockito.ArgumentMatchers.eq(9L),
            org.mockito.ArgumentMatchers.eq(8L), any());
        verify(categoryRepository).delete(english);
        verify(categoryRepository).saveAll(anyList());
    }

    private static BookCategory category(Long id, String name, String icon, int sortOrder, boolean systemDefault) {
        BookCategory cat = new BookCategory();
        cat.setId(id);
        cat.setName(name);
        cat.setIcon(icon);
        cat.setSortOrder(sortOrder);
        cat.setSystemDefault(systemDefault);
        return cat;
    }

    private static Books book(Long id, String title, Long categoryId) {
        Books book = new Books();
        book.setId(id);
        book.setTitle(title);
        book.setCategoryId(categoryId);
        return book;
    }
}
