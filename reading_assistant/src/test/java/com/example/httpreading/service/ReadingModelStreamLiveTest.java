package com.example.httpreading.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

import com.example.httpreading.service.ai.ChatStream;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;
import org.springframework.test.util.ReflectionTestUtils;

@EnabledIfSystemProperty(named = "reading.stream.live", matches = "true")
class ReadingModelStreamLiveTest {
    @Test
    void streamsRealModelTextAndRecordsFirstTokenAndTotalLatency() {
        ModelClient model = configuredModel();
        String prompt = "请用一句不超过三十个汉字的话解释什么是比喻。";
        long start = System.nanoTime();
        assertFalse(model.chatOnce(prompt).isBlank());
        long synchronousMs = millisSince(start);
        RecordingStream stream = new RecordingStream(false);
        String answer = model.streamChat(prompt, stream);
        assertFalse(answer.isBlank());
        assertEquals(answer, stream.text.toString());
        assertTrue(stream.firstTokenMs >= 0);
        System.out.printf("[READING_STREAM_LIVE] sync_total_ms=%d stream_first_token_ms=%d stream_total_ms=%d%n",
            synchronousMs, stream.firstTokenMs, millisSince(stream.started));
    }

    @Test
    void cancelsTheRealUpstreamCallAfterReceivingText() {
        RecordingStream stream = new RecordingStream(true);
        assertThrows(CancellationException.class, () -> configuredModel().streamChat(
            "请用一百字解释阅读时为什么要结合上下文理解一句话。", stream));
        assertFalse(stream.text.isEmpty());
        assertTrue(stream.cancelled);
        System.out.println("[READING_STREAM_LIVE] upstream_cancelled_after_first_delta=true");
    }

    private static ModelClient configuredModel() {
        String key = environment("DEEPSEEK_API_KEY", environment("MODEL_API_KEY", ""));
        assumeTrue(!key.isBlank(), "Set DEEPSEEK_API_KEY or MODEL_API_KEY for live acceptance");
        ModelClient model = new ModelClient();
        ReflectionTestUtils.setField(model, "apiKey", key);
        ReflectionTestUtils.setField(model, "baseUrl",
            environment("MODEL_BASE_URL", "https://api.deepseek.com/chat/completions"));
        ReflectionTestUtils.setField(model, "chatModel", environment("MODEL_CHAT_MODEL", "deepseek-chat"));
        return model;
    }

    private static String environment(String name, String fallback) {
        String value = System.getenv(name);
        return value == null || value.isBlank() ? fallback : value;
    }

    private static long millisSince(long start) {
        return TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start);
    }

    private static final class RecordingStream implements ChatStream {
        private final boolean stopAfterFirstDelta;
        private final StringBuilder text = new StringBuilder();
        private final long started = System.nanoTime();
        private long firstTokenMs = -1;
        private Call call;
        private boolean cancelled;

        RecordingStream(boolean stopAfterFirstDelta) {
            this.stopAfterFirstDelta = stopAfterFirstDelta;
        }

        @Override
        public void stage(String stage) {}

        @Override
        public void delta(String delta) {
            if (firstTokenMs < 0) firstTokenMs = millisSince(started);
            text.append(delta);
            if (stopAfterFirstDelta) {
                call.cancel();
                cancelled = call.isCanceled();
                throw new CancellationException("Stopped after the first model delta");
            }
        }

        @Override
        public void reset() {
            text.setLength(0);
        }

        @Override
        public void checkActive() {
            if (cancelled) throw new CancellationException();
        }

        @Override
        public void attach(Call call) {
            this.call = call;
        }

        @Override
        public void detach(Call call) {
            if (this.call == call) this.call = null;
        }
    }
}
