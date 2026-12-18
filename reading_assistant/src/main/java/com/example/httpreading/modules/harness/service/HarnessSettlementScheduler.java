package com.example.httpreading.modules.harness.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Periodic daemon that checks the 20-minute silence valve for post-session settlement, runs
 * nightly 3:00 AM active-insight compaction, and runs nightly 3:15 AM theme evolution analysis.
 */
@Component
public class HarnessSettlementScheduler {
    private static final Logger log = LoggerFactory.getLogger(HarnessSettlementScheduler.class);

    private final HarnessSettlementService settlementService;
    private final HarnessInsightCompactionService compactionService;
    private final HarnessSubjectEvolutionService evolutionService;
    private final boolean settlementEnabled;
    private final boolean compactionEnabled;
    private final boolean evolutionEnabled;

    public HarnessSettlementScheduler(
            HarnessSettlementService settlementService,
            HarnessInsightCompactionService compactionService,
            HarnessSubjectEvolutionService evolutionService,
            @Value("${app.harness.settlement-enabled:true}") boolean settlementEnabled,
            @Value("${app.harness.compaction-enabled:true}") boolean compactionEnabled,
            @Value("${app.harness.evolution-enabled:true}") boolean evolutionEnabled) {
        this.settlementService = settlementService;
        this.compactionService = compactionService;
        this.evolutionService = evolutionService;
        this.settlementEnabled = settlementEnabled;
        this.compactionEnabled = compactionEnabled;
        this.evolutionEnabled = evolutionEnabled;
    }

    @Scheduled(fixedDelayString = "${app.harness.settlement-poll-ms:60000}")
    public void pollDueSessions() {
        if (!settlementEnabled) {
            return;
        }
        int settled = settlementService.settleDueSessions();
        if (settled > 0) {
            log.info("Settled {} idle harness dialogue session(s)", settled);
        }
    }

    @Scheduled(cron = "${app.harness.compaction-cron:0 0 3 * * ?}", zone = "${TZ:Asia/Shanghai}")
    public void compactExcessiveActiveInsights() {
        if (!compactionEnabled) {
            return;
        }
        int compacted = compactionService.compactAllExceedingInquiries();
        if (compacted > 0) {
            log.info("Compacted active insights for {} harness inquiry(ies)", compacted);
        }
    }

    @Scheduled(cron = "${app.harness.evolution-cron:0 15 3 * * ?}", zone = "${TZ:Asia/Shanghai}")
    public void analyzeThemeEvolution() {
        if (!evolutionEnabled) {
            return;
        }
        int proposals = evolutionService.analyzeAllUsers();
        if (proposals > 0) {
            log.info("Analyzed theme evolution with {} pending proposal(s)", proposals);
        }
    }
}
