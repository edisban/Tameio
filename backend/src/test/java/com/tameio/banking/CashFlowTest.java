package com.tameio.banking;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class CashFlowTest {

    private static final YearMonth OCTOBER = YearMonth.of(2026, 10);
    private static final YearMonth NOVEMBER = YearMonth.of(2026, 11);

    private static PostingRepository.Flow flow(String amount, String at, EntryKind kind) {
        return new PostingRepository.Flow(new BigDecimal(amount), Instant.parse(at), kind);
    }

    private static final List<PostingRepository.Flow> FLOWS = List.of(
        flow("3000", "2026-10-05T10:00:00Z", EntryKind.INCOMING_PAYMENT),
        flow("-1200", "2026-10-07T10:00:00Z", EntryKind.OUTGOING_PAYMENT),
        flow("5000", "2026-11-02T10:00:00Z", EntryKind.INCOMING_PAYMENT),
        flow("20000", "2026-11-10T10:00:00Z", EntryKind.LOAN_DISBURSEMENT),
        flow("-800", "2026-11-12T10:00:00Z", EntryKind.OUTGOING_PAYMENT));

    @Test
    void eachMonthHasItsMoneyInAndOut() {
        List<CashFlowService.Month> months = CashFlowService.byMonth(new BigDecimal("26000"), FLOWS, OCTOBER, NOVEMBER);

        assertThat(months).extracting(CashFlowService.Month::month).containsExactly(OCTOBER, NOVEMBER);
        assertThat(months.get(0).income()).isEqualByComparingTo("3000");
        assertThat(months.get(0).expenses()).isEqualByComparingTo("1200");
        assertThat(months.get(1).expenses()).isEqualByComparingTo("800");
    }

    @Test
    void aLoanPaidInIsNotIncome() {
        List<CashFlowService.Month> months = CashFlowService.byMonth(new BigDecimal("26000"), FLOWS, OCTOBER, NOVEMBER);

        assertThat(months.get(1).income()).isEqualByComparingTo("5000");
    }

    @Test
    void eachMonthEndsOnTodaysBalanceLessWhatCameAfter() {
        List<CashFlowService.Month> months = CashFlowService.byMonth(new BigDecimal("26000"), FLOWS, OCTOBER, NOVEMBER);

        // November moved +24.200 (the loan counts for the balance), so October ended on 1.800
        assertThat(months.get(0).closingBalance()).isEqualByComparingTo("1800");
        assertThat(months.get(1).closingBalance()).isEqualByComparingTo("26000");
    }

    @Test
    void monthsAreAthensCalendarMonths() {
        // 22:30 UTC on 31 October is already 1 November in Athens
        var lateNight = List.of(flow("100", "2026-10-31T22:30:00Z", EntryKind.INCOMING_PAYMENT));

        List<CashFlowService.Month> months = CashFlowService.byMonth(new BigDecimal("100"), lateNight, OCTOBER, NOVEMBER);

        assertThat(months.get(0).income()).isZero();
        assertThat(months.get(1).income()).isEqualByComparingTo("100");
    }
}
