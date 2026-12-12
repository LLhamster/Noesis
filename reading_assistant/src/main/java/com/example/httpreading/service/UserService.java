package com.example.httpreading.service;

import com.example.httpreading.common.web.ErrorCode;
import com.example.httpreading.repository.UserRepository;

import java.time.LocalDateTime;
import java.util.Optional;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import com.example.httpreading.domain.user.User;
import com.example.httpreading.domain.user.UserRole;

@Service
public class UserService {
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public UserService(UserRepository userRepository, PasswordEncoder passwordEncoder){
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    public Optional<User> findByUsername(String username){
        return userRepository.findByUsername(username);
    }

    public Optional<User> findById(Long id){
        return userRepository.findById(id);
    }

    public User regisiter(String username, String password){
        userRepository.findByUsername(username).ifPresent(u -> {
            ErrorCode.DUPLICATE_USERNAME.throwException();
        });
        User user = new User();
        user.setCreateTime(LocalDateTime.now());
        // BCrypt hash
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setUsername(username);
        user.setRole(UserRole.USER);
        return userRepository.save(user);
    }

    public UserRole getRole(Long userId) {
        if (userId == null) {
            return UserRole.USER;
        }
        return findById(userId)
                .map(User::getRole)
                .orElse(UserRole.USER);
    }

    public boolean isAdmin(Long userId) {
        return getRole(userId) == UserRole.ADMIN;
    }

    /**
     * 返回用户（若账号存在且密码匹配），否则 Optional.empty()
     */
    public Optional<User> authenticate(String username, String rawPassword){
        return userRepository.findByUsername(username)
                .filter(u -> passwordEncoder.matches(rawPassword, u.getPasswordHash()));
    }

    public Optional<User> login(String username, String password){
        // 保留老接口以减少改动，但请优先使用 authenticate
        return userRepository.findByUsername(username);
    }

}
