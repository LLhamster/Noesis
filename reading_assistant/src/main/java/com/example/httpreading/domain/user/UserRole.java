package com.example.httpreading.domain.user;

import java.util.Locale;

public enum UserRole {
    USER,
    ADMIN;

    public static UserRole fromString(String value) {
        if (value == null || value.isBlank()) {
            return USER;
        }
        try {
            return UserRole.valueOf(value.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            return USER;
        }
    }
}
