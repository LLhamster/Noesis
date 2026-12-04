package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.jupiter.api.Test;

class RagHorizonFilterTest {

    @Test
    void addsReadingHorizonRangeFilterWhenMaxChapterProvided() {
        JSONObject filterQuery = RagService.buildFilterQuery(22L, null, 5);
        JSONArray filters = filterQuery.getJSONObject("bool").getJSONArray("filter");
        assertEquals(2, filters.length());
        assertEquals(22L, filters.getJSONObject(0).getJSONObject("term").getLong("bookId"));
        assertEquals(5, filters.getJSONObject(1).getJSONObject("range").getJSONObject("chapterIndex").getInt("lte"));
    }

    @Test
    void omitsChapterRangeFilterWhenUnreadAllowedAndSetsMinScore() {
        JSONObject body = RagService.buildKnnSearchBody(
            List.of(0.1f, 0.2f), 3, 22L, null, null, 1.35d);
        assertEquals(1.35d, body.getDouble("min_score"));
        JSONArray filters = body.getJSONObject("query")
            .getJSONObject("script_score")
            .getJSONObject("query")
            .getJSONObject("bool")
            .getJSONArray("filter");
        assertEquals(1, filters.length());
        assertFalse(filters.toString().contains("range"));

        JSONObject noMinScore = RagService.buildKnnSearchBody(
            List.of(0.1f, 0.2f), 3, 22L, 4, 8, 0.0d);
        assertFalse(noMinScore.has("min_score"));
        assertTrue(noMinScore.toString().contains("\"chapterIndex\":4"));
    }

    @Test
    void buildsCrossBookHorizonFilterWithPerBookChapterLteBounds() {
        JSONObject filter = RagService.buildCrossBookHorizonFilter(java.util.Map.of(10L, 3, 12L, 0));
        JSONArray should = filter.getJSONObject("bool").getJSONArray("should");
        assertEquals(1, should.length());
        assertEquals(1, filter.getJSONObject("bool").getInt("minimum_should_match"));
        JSONArray pair = should.getJSONObject(0).getJSONObject("bool").getJSONArray("filter");
        assertEquals(10L, pair.getJSONObject(0).getJSONObject("term").getLong("bookId"));
        assertEquals(3, pair.getJSONObject(1).getJSONObject("range").getJSONObject("chapterIndex").getInt("lte"));
    }
}
