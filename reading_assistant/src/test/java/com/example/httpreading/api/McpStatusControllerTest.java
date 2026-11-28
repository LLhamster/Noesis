package com.example.httpreading.api;

import com.example.httpreading.modules.mcp.McpServerConfig;
import com.example.httpreading.modules.mcp.ReadingMcpToolService;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;

import java.util.List;
import java.util.Map;
import java.util.Set;

import com.example.httpreading.common.web.CommonResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.modelcontextprotocol.json.McpJsonMapper;
import io.modelcontextprotocol.server.McpSyncServer;
import io.modelcontextprotocol.server.transport.HttpServletStreamableServerTransportProvider;
import org.junit.jupiter.api.Test;

class McpStatusControllerTest {

    @Test
    void statusReturnsRegisteredTools() {
        McpServerConfig config = new McpServerConfig();
        McpJsonMapper jsonMapper = config.mcpJsonMapper(new ObjectMapper());
        HttpServletStreamableServerTransportProvider transportProvider =
            config.mcpTransportProvider(jsonMapper);
        McpSyncServer server = config.mcpSyncServer(transportProvider, mock(ReadingMcpToolService.class));

        CommonResponse<Map<String, Object>> response = new McpStatusController(server).status();

        assertEquals(0, response.getCode());
        assertEquals(true, response.getData().get("enabled"));
        assertEquals("/mcp", response.getData().get("endpoint"));
        @SuppressWarnings("unchecked")
        List<String> tools = (List<String>) response.getData().get("tools");
        assertEquals(Set.of(
            "memory_search", "memory_remember_turn", "profile_list_categories",
            "profile_get_category_detail", "profile_search_relevant", "rag_retrieve", "rag_answer",
            "context_build", "context_get_recent_dialogue", "context_get_current_page",
            "web_search", "web_fetch"), Set.copyOf(tools));
        server.close();
    }
}
