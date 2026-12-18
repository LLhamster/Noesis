package com.example.httpreading.modules.profile.service;

import com.example.httpreading.domain.user.User;
import com.example.httpreading.modules.profile.dto.ProfileDtos.ProfileUpdateRequest;
import com.example.httpreading.modules.profile.dto.ProfileDtos.ProfileUpdateResponse;
import com.example.httpreading.repository.UserRepository;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 定时为所有用户执行画像提取与更新。
 */
@Component
@ConditionalOnProperty(prefix = "app.profile.schedule", name = "enabled", havingValue = "true", matchIfMissing = true)
public class ProfileScheduleTask {

    private static final Logger log = LoggerFactory.getLogger(ProfileScheduleTask.class);

    private final UserRepository userRepository;
    private final ProfileUpdateService profileUpdateService;

    public ProfileScheduleTask(UserRepository userRepository,
                               ProfileUpdateService profileUpdateService) {
        this.userRepository = userRepository;
        this.profileUpdateService = profileUpdateService;
    }

    @Scheduled(cron = "${app.profile.schedule.cron:0 0 2 * * ?}")
    public void runDailyProfileUpdate() {
        List<User> users = userRepository.findAll();
        log.info("开始执行定时用户画像更新，共 {} 个用户", users.size());
        int updated = 0;
        for (User user : users) {
            try {
                ProfileUpdateResponse response = profileUpdateService.updateProfileManually(
                    new ProfileUpdateRequest(String.valueOf(user.getId()), null, null, null, null, null));
                if ("updated".equals(response.status())) {
                    updated++;
                }
            } catch (Exception e) {
                log.warn("定时更新用户画像失败 userId={}: {}", user.getId(), e.getMessage());
            }
        }
        log.info("定时用户画像更新完成，成功更新 {} 个用户", updated);
    }
}
