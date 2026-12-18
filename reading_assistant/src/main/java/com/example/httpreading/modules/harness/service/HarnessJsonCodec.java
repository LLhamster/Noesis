package com.example.httpreading.modules.harness.service;

import java.util.ArrayList;
import java.util.List;

import org.springframework.stereotype.Component;

import com.example.httpreading.modules.harness.dto.HarnessDtos.DigestCard;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

@Component
public class HarnessJsonCodec {
    private static final TypeReference<List<String>> STRING_LIST_TYPE = new TypeReference<>() {};
    private final ObjectMapper objectMapper;

    public HarnessJsonCodec(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    public List<String> readStringList(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            List<String> parsed = objectMapper.readValue(json, STRING_LIST_TYPE);
            if (parsed == null) {
                return List.of();
            }
            List<String> cleaned = new ArrayList<>();
            for (String item : parsed) {
                if (item != null && !item.isBlank()) {
                    cleaned.add(item.trim());
                }
            }
            return cleaned;
        } catch (Exception ignored) {
            return List.of();
        }
    }

    public String writeStringList(List<String> items) {
        List<String> cleaned = new ArrayList<>();
        if (items != null) {
            for (String item : items) {
                if (item != null && !item.isBlank()) {
                    cleaned.add(item.trim());
                }
            }
        }
        try {
            return objectMapper.writeValueAsString(cleaned);
        } catch (Exception e) {
            return "[]";
        }
    }

    public DigestCard readDigestCard(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, DigestCard.class);
        } catch (Exception ignored) {
            return null;
        }
    }

    public String writeDigestCard(DigestCard card) {
        if (card == null) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(card);
        } catch (Exception e) {
            return null;
        }
    }
}
