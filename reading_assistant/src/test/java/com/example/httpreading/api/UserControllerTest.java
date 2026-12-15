package com.example.httpreading.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import com.example.httpreading.common.web.CommonResponse;
import com.example.httpreading.domain.user.User;
import com.example.httpreading.domain.user.UserRole;
import com.example.httpreading.dto.AuthRequest;
import com.example.httpreading.common.security.JwtService;
import com.example.httpreading.service.RefreshTokenService;
import com.example.httpreading.service.UserService;

class UserControllerTest {

    private final UserService userService = mock(UserService.class);
    private final JwtService jwtService = mock(JwtService.class);
    private final RefreshTokenService refreshTokenService = mock(RefreshTokenService.class);
    private final UserController controller = new UserController(userService, jwtService, refreshTokenService);

    @Test
    void loginReturnsTokenExpirationForClientLifecycle() {
        User user = user(7L, "reader");
        Instant expiresAt = Instant.parse("2026-11-04T12:00:00Z");
        AuthRequest request = new AuthRequest();
        request.setUsername("reader");
        request.setPassword("secret");

        when(userService.authenticate("reader", "secret")).thenReturn(Optional.of(user));
        when(jwtService.issueToken(7L, "reader", UserRole.USER))
                .thenReturn(new JwtService.IssuedToken("signed-token", expiresAt));
        Instant refreshExpiresAt = Instant.parse("2027-05-03T12:00:00Z");
        when(refreshTokenService.issue(7L))
                .thenReturn(new RefreshTokenService.IssuedRefreshToken("refresh-abc", refreshExpiresAt));

        CommonResponse<Map<String, Object>> response = controller.login(request);

        assertThat(response.getData()).containsEntry("token", "signed-token");
        assertThat(response.getData()).containsEntry("expiresAt", expiresAt);
        assertThat(response.getData()).containsEntry("refreshToken", "refresh-abc");
        assertThat(response.getData()).containsEntry("refreshExpiresAt", refreshExpiresAt);
        assertThat(response.getData()).containsEntry("role", "USER");
    }

    @Test
    void refreshIssuesNewAccessTokenAndSlidesRefreshExpiry() {
        User admin = user(1L, "admin");
        admin.setRole(UserRole.ADMIN);
        Instant nextAccessExpiry = Instant.parse("2026-12-22T12:00:00Z");
        Instant nextRefreshExpiry = Instant.parse("2027-06-13T12:00:00Z");
        when(refreshTokenService.verifyAndSlide("valid-refresh"))
                .thenReturn(Optional.of(new RefreshTokenService.RefreshedSession(1L, "valid-refresh", nextRefreshExpiry)));
        when(userService.findById(1L)).thenReturn(Optional.of(admin));
        when(jwtService.issueToken(1L, "admin", UserRole.ADMIN))
                .thenReturn(new JwtService.IssuedToken("new-jwt", nextAccessExpiry));

        ResponseEntity<CommonResponse<Map<String, Object>>> response =
                controller.refresh(Map.of("refreshToken", "valid-refresh"));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isNotNull();
        assertThat(response.getBody().getData())
                .containsEntry("token", "new-jwt")
                .containsEntry("refreshToken", "valid-refresh")
                .containsEntry("role", "ADMIN");
    }

    @Test
    void refreshReturns401WhenRefreshTokenInvalid() {
        when(refreshTokenService.verifyAndSlide("expired-refresh")).thenReturn(Optional.empty());

        ResponseEntity<CommonResponse<Map<String, Object>>> response =
                controller.refresh(Map.of("refreshToken", "expired-refresh"));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void sessionReturnsAuthenticatedUser() {
        User admin = user(1L, "admin");
        admin.setRole(UserRole.ADMIN);
        when(userService.findById(1L)).thenReturn(Optional.of(admin));

        CommonResponse<Map<String, Object>> response = controller.session(1L);

        assertThat(response.getData())
                .containsEntry("id", 1L)
                .containsEntry("username", "admin")
                .containsEntry("role", "ADMIN");
    }

    private User user(Long id, String username) {
        User user = new User();
        user.setId(id);
        user.setUsername(username);
        return user;
    }
}
