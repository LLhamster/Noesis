package com.example.httpreading.common.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.httpreading.domain.user.UserRole;

@WebMvcTest(SecurityConfigTest.ProbeController.class)
@Import({
    SecurityConfig.class,
    JwtAuthFilter.class,
    AuthenticationErrorHandler.class,
    AccessDeniedErrorHandler.class,
    SecurityConfigTest.ProbeController.class
})
@TestPropertySource(properties = "app.cors.allowed-origins=http://localhost:5173")
class SecurityConfigTest {
    @Autowired
    private MockMvc mockMvc;

    @MockBean
    private JwtService jwtService;

    @Test
    void protectsAiEndpointsByDefault() throws Exception {
        mockMvc.perform(get("/api/ai/probe"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value(40101));
    }

    @Test
    void protectsAdminEndpointsByDefault() throws Exception {
        mockMvc.perform(get("/api/admin/probe"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value(40101));
    }

    @Test
    void forbidsNonAdminFromAdminEndpoints() throws Exception {
        org.mockito.Mockito.when(jwtService.getUserId("user-token")).thenReturn(7L);
        org.mockito.Mockito.when(jwtService.getRole("user-token")).thenReturn(UserRole.USER);
        mockMvc.perform(get("/api/admin/probe")
                .header("Authorization", "Bearer user-token"))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value(40301));
    }

    @Test
    void allowsAdminOnAdminEndpoints() throws Exception {
        org.mockito.Mockito.when(jwtService.getUserId("admin-token")).thenReturn(1L);
        org.mockito.Mockito.when(jwtService.getRole("admin-token")).thenReturn(UserRole.ADMIN);
        mockMvc.perform(get("/api/admin/probe")
                .header("Authorization", "Bearer admin-token"))
            .andExpect(status().isOk());
    }

    @Test
    void protectsClientBookFilesByDefault() throws Exception {
        mockMvc.perform(get("/api/client/books/probe"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value(40101));
    }

    @Test
    void protectsClientLibraryByDefault() throws Exception {
        mockMvc.perform(get("/api/client/books"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value(40101));
    }

    @Test
    void protectsAuthSessionEndpoint() throws Exception {
        mockMvc.perform(get("/api/auth/session"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value(40101));
    }

    @Test
    void permitsMobileBookReadEndpoints() throws Exception {
        mockMvc.perform(get("/api/mobile/books/probe"))
            .andExpect(status().isOk());
    }

    @Test
    void keepsMcpEndpointsAvailableForConfiguredLocalClient() throws Exception {
        mockMvc.perform(get("/mcp/probe"))
            .andExpect(status().isOk());
    }

    @Test
    void authenticatedStreamingResponseCanFinishAsyncDispatch() throws Exception {
        org.mockito.Mockito.when(jwtService.getUserId("valid")).thenReturn(42L);
        var result = mockMvc.perform(get("/api/ai/chat/streams/probe")
                .header("Authorization", "Bearer valid"))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.request().asyncStarted())
            .andReturn();
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch(result))
            .andExpect(status().isOk());
    }

    @RestController
    static class ProbeController {
        @GetMapping(path = "/api/ai/chat/streams/probe", produces = "text/event-stream")
        org.springframework.web.servlet.mvc.method.annotation.SseEmitter stream() throws Exception {
            var emitter = new org.springframework.web.servlet.mvc.method.annotation.SseEmitter();
            emitter.send("done");
            emitter.complete();
            return emitter;
        }


        @GetMapping({
            "/api/ai/probe",
            "/api/admin/probe",
            "/api/client/books/probe",
            "/api/client/books",
            "/api/auth/session",
            "/api/mobile/books/probe",
            "/mcp/probe"
        })
        String probe() {
            return "ok";
        }
    }
}
