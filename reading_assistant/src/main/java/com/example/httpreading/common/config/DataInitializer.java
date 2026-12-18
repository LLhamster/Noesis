package com.example.httpreading.common.config;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import com.example.httpreading.domain.user.User;
import com.example.httpreading.repository.UserRepository;

@Component
public class DataInitializer implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DataInitializer.class);

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public DataInitializer(UserRepository userRepository,
                          PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    private final Random random = new Random();

    // ==================== 用户数据 ====================
    private static final String[][] USERS_DATA = {
        {"test", "123456", "测试用户"},
        {"admin", "admin123", "管理员"},
        {"john", "john888", "普通用户"},
    };

    @Override
    @Transactional
    public void run(String... args) {
        if (userRepository.count() > 0) {
            ensureBuiltInAdminRole();
            return;
        }

        List<User> users = createUsers();
        log.info("已初始化 {} 个内置用户", users.size());
    }

    private List<User> createUsers() {
        List<User> users = new ArrayList<>();
        for (String[] userData : USERS_DATA) {
            User user = new User();
            user.setUsername(userData[0]);
            user.setPasswordHash(passwordEncoder.encode(userData[1]));
            user.setRole("admin".equals(userData[0])
                    ? com.example.httpreading.domain.user.UserRole.ADMIN
                    : com.example.httpreading.domain.user.UserRole.USER);
            user.setCreateTime(LocalDateTime.now().minusDays(random.nextInt(30)));
            users.add(userRepository.save(user));
        }
        return users;
    }

    private void ensureBuiltInAdminRole() {
        userRepository.findByUsername("admin").ifPresent(admin -> {
            if (admin.getRole() != com.example.httpreading.domain.user.UserRole.ADMIN) {
                admin.setRole(com.example.httpreading.domain.user.UserRole.ADMIN);
                userRepository.save(admin);
                log.info("已将内置 admin 账号角色升级为 ADMIN");
            }
        });
    }
}
