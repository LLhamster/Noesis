package com.example.httpreading.service;

import java.util.Collection;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.domain.entity.Books;
import com.example.httpreading.repository.BooksRepository;

@Service
public class BookContentAccess {
    private final BooksRepository books;

    public BookContentAccess(BooksRepository books) {
        this.books = books;
    }

    public void requireReadable(Long bookId) {
        if (books.findById(bookId).isEmpty()) {
            throw ErrorCode.BOOK_NOT_FOUND.toException();
        }
    }

    public Set<Long> readableIds(Collection<Long> bookIds) {
        return books.findAllById(bookIds.stream().filter(Objects::nonNull).distinct().toList())
                .stream().map(Books::getId)
                .collect(Collectors.toSet());
    }
}
