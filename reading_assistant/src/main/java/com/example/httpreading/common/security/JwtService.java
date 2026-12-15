package com.example.httpreading.common.security;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

import javax.crypto.SecretKey;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.example.httpreading.domain.user.UserRole;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;

@Service
public class JwtService {

    // 最少 32 字节；可通过环境变量/配置覆盖
    private final SecretKey key;
    private final long ttlSeconds;

    public JwtService(
            @Value("${security.jwt.secret:change-me-change-me-change-me-change-me}") String secret,
            @Value("${security.jwt.ttlSeconds:604800}") long ttlSeconds) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.ttlSeconds = ttlSeconds;
    }

    public String generateToken(Long userId, String username) {
        return issueToken(userId, username, UserRole.USER).token();
    }

    public IssuedToken issueToken(Long userId, String username) {
        return issueToken(userId, username, UserRole.USER);
    }

    public IssuedToken issueToken(Long userId, String username, UserRole role) {
        UserRole effectiveRole = role != null ? role : UserRole.USER;
        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(ttlSeconds);
        String token = Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("username", username)
                .claim("role", effectiveRole.name())
                .issuedAt(Date.from(now))
                .expiration(Date.from(expiresAt))
                .signWith(key)
                .compact();
        return new IssuedToken(token, expiresAt);
    }

    public UserRole getRole(String token) {
        Claims claims = parseClaims(token);
        return UserRole.fromString(claims.get("role", String.class));
    }

    public Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    public Long getUserId(String token) {
        Claims claims = parseClaims(token);
        return Long.valueOf(claims.getSubject());
    }

    public record IssuedToken(String token, Instant expiresAt) {}
}
