package com.example.httpreading.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.domain.user.UserRefreshToken;
import com.example.httpreading.repository.UserRefreshTokenRepository;

@Service
public class RefreshTokenService {

    private static final int TOKEN_BYTE_LENGTH = 32;
    private static final long MIN_TTL_DAYS = 1L;

    private final UserRefreshTokenRepository repository;
    private final long refreshTtlDays;
    private final Clock clock;
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired
    public RefreshTokenService(
            UserRefreshTokenRepository repository,
            @Value("${security.jwt.refreshTtlDays:180}") long refreshTtlDays) {
        this(repository, refreshTtlDays, Clock.systemUTC());
    }

    RefreshTokenService(UserRefreshTokenRepository repository, long refreshTtlDays, Clock clock) {
        this.repository = repository;
        this.refreshTtlDays = Math.max(MIN_TTL_DAYS, refreshTtlDays);
        this.clock = clock;
    }

    public record IssuedRefreshToken(String token, Instant expiresAt) {}

    public record RefreshedSession(Long userId, String token, Instant expiresAt) {}

    @Transactional
    public IssuedRefreshToken issue(Long userId) {
        byte[] bytes = new byte[TOKEN_BYTE_LENGTH];
        secureRandom.nextBytes(bytes);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        Instant now = clock.instant();
        Instant expiresAt = now.plus(refreshTtlDays, ChronoUnit.DAYS);

        UserRefreshToken entity = new UserRefreshToken();
        entity.setUserId(userId);
        entity.setTokenHash(sha256Hex(rawToken));
        entity.setExpiresAt(expiresAt);
        entity.setRevoked(false);
        entity.setCreatedAt(now);
        entity.setLastUsedAt(now);
        repository.save(entity);
        return new IssuedRefreshToken(rawToken, expiresAt);
    }

    @Transactional
    public Optional<RefreshedSession> verifyAndSlide(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return Optional.empty();
        }
        String trimmed = rawRefreshToken.trim();
        Optional<UserRefreshToken> existingOpt = repository.findByTokenHash(sha256Hex(trimmed));
        if (existingOpt.isEmpty()) {
            return Optional.empty();
        }
        UserRefreshToken entity = existingOpt.get();
        Instant now = clock.instant();
        if (entity.isRevoked() || !entity.getExpiresAt().isAfter(now)) {
            return Optional.empty();
        }
        Instant nextExpiresAt = now.plus(refreshTtlDays, ChronoUnit.DAYS);
        entity.setLastUsedAt(now);
        entity.setExpiresAt(nextExpiresAt);
        repository.save(entity);
        return Optional.of(new RefreshedSession(entity.getUserId(), trimmed, nextExpiresAt));
    }

    @Transactional
    public void revoke(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        repository.findByTokenHash(sha256Hex(rawRefreshToken.trim())).ifPresent(entity -> {
            if (!entity.isRevoked()) {
                entity.setRevoked(true);
                repository.save(entity);
            }
        });
    }

    static String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashed = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hashed);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 algorithm unavailable", e);
        }
    }
}
