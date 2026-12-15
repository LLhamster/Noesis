package com.example.httpreading.api;


import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import com.example.httpreading.domain.user.User;
import com.example.httpreading.dto.AuthRequest;
import com.example.httpreading.common.security.JwtService;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.common.web.*;
import com.example.httpreading.service.RefreshTokenService;
import com.example.httpreading.service.UserService;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/auth")
public class UserController {

    private static final Logger log = LoggerFactory.getLogger(UserController.class);

    private final UserService userService;
    private final JwtService jwtService;
    private final RefreshTokenService refreshTokenService;

    public UserController(UserService userService, JwtService jwtService) {
        this(userService, jwtService, null);
    }

    @Autowired
    public UserController(
            UserService userService,
            JwtService jwtService,
            RefreshTokenService refreshTokenService) {
        this.userService = userService;
        this.jwtService = jwtService;
        this.refreshTokenService = refreshTokenService;
    }

    @PostMapping("/register")
    public CommonResponse<Map<String, Object>> regisiter(@Valid @RequestBody AuthRequest data){
        log.info("用户注册尝试 - username:{}", data.getUsername());
        User user = userService.regisiter(data.getUsername(), data.getPassword());
        log.info("用户注册成功 - userId:{}, username:{}, role:{}", user.getId(), user.getUsername(), user.getRole());
        return CommonResponse.success(Map.of(
                "id", user.getId(),
                "username", user.getUsername(),
                "role", user.getRole().name()));
    }

    @PostMapping("/login")
    public CommonResponse<Map<String, Object>> login(@Valid @RequestBody AuthRequest data){
        log.info("用户登录尝试 - username:{}", data.getUsername());
        User user = userService.authenticate(data.getUsername(), data.getPassword())
                .orElseThrow(() -> {
                    log.warn("用户登录失败 - username:{}, reason:用户名或密码错误", data.getUsername());
                    return new IllegalArgumentException("用户名或密码错误");
                });

        JwtService.IssuedToken issuedToken = jwtService.issueToken(user.getId(), user.getUsername(), user.getRole());
        log.info("用户登录成功 - userId:{}, username:{}, role:{}", user.getId(), user.getUsername(), user.getRole());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("token", issuedToken.token());
        payload.put("tokenType", "Bearer");
        payload.put("expiresAt", issuedToken.expiresAt());
        if (refreshTokenService != null) {
            RefreshTokenService.IssuedRefreshToken refresh = refreshTokenService.issue(user.getId());
            payload.put("refreshToken", refresh.token());
            payload.put("refreshExpiresAt", refresh.expiresAt());
        }
        payload.put("id", user.getId());
        payload.put("username", user.getUsername());
        payload.put("role", user.getRole().name());
        return CommonResponse.success(payload);
    }

    @PostMapping("/refresh")
    public ResponseEntity<CommonResponse<Map<String, Object>>> refresh(
            @RequestBody(required = false) Map<String, String> body) {
        if (refreshTokenService == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(CommonResponse.error(401, "登录已过期，请重新登录"));
        }
        String rawRefreshToken = body == null ? null : body.get("refreshToken");
        Optional<RefreshTokenService.RefreshedSession> refreshedOpt =
                refreshTokenService.verifyAndSlide(rawRefreshToken);
        if (refreshedOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(CommonResponse.error(401, "登录已过期，请重新登录"));
        }
        RefreshTokenService.RefreshedSession refreshed = refreshedOpt.get();
        Optional<User> userOpt = userService.findById(refreshed.userId());
        if (userOpt.isEmpty()) {
            refreshTokenService.revoke(rawRefreshToken);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(CommonResponse.error(401, "用户不存在，请重新登录"));
        }
        User user = userOpt.get();
        JwtService.IssuedToken issuedToken = jwtService.issueToken(user.getId(), user.getUsername(), user.getRole());
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("token", issuedToken.token());
        payload.put("tokenType", "Bearer");
        payload.put("expiresAt", issuedToken.expiresAt());
        payload.put("refreshToken", refreshed.token());
        payload.put("refreshExpiresAt", refreshed.expiresAt());
        payload.put("id", user.getId());
        payload.put("username", user.getUsername());
        payload.put("role", user.getRole().name());
        return ResponseEntity.ok(CommonResponse.success(payload));
    }

    @PostMapping("/logout")
    public CommonResponse<Map<String, Object>> logout(
            @RequestBody(required = false) Map<String, String> body) {
        if (refreshTokenService != null && body != null) {
            refreshTokenService.revoke(body.get("refreshToken"));
        }
        return CommonResponse.success(Map.of("ok", true));
    }

    @GetMapping("/session")
    public CommonResponse<Map<String, Object>> session(
            @RequestAttribute(name = "userId") Long userId) {
        User user = userService.findById(userId)
                .orElseThrow(() -> new IllegalArgumentException("用户不存在"));
        return CommonResponse.success(Map.of(
                "id", user.getId(),
                "username", user.getUsername(),
                "role", user.getRole().name()));
    }

}
