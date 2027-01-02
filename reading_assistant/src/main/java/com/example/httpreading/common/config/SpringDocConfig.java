package com.example.httpreading.common.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;

@Configuration
public class SpringDocConfig {
    @Bean
    public OpenAPI noesisOpenAPI() {
        return new OpenAPI()
                .info(new Info()
                        .title("Noesis Reading Assistant API")
                        .description("Noesis 智能阅读助手后端服务接口文档")
                        .version("v0.7.3"));
    }
}
