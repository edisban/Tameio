package com.tameio.banking;

import com.tameio.identity.BusinessService;
import com.tameio.platform.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * The business's money month by month, for its overview: what came in (loans paid in left out, since a loan is not
 * income), what went out, and the balance at each month's end. Months are calendar months in Athens.
 */
@Service
@RequiredArgsConstructor
class CashFlowService {

    static final ZoneId ATHENS = ZoneId.of("Europe/Athens");
    static final int MAX_MONTHS = 24;

    /** One calendar month: money in, money out, and the balance when it ended (or now, for the current month). */
    public record Month(YearMonth month, BigDecimal income, BigDecimal expenses, BigDecimal closingBalance) {
    }

    public record CashFlow(BigDecimal balance, List<Month> months) {
    }

    private final BankAccountRepository accounts;
    private final PostingRepository postings;
    private final BusinessService businesses;
    private final Clock clock;

    @Transactional(readOnly = true)
    public CashFlow cashFlow(CurrentUser user, UUID businessId, int months) {
        businesses.checkAccess(user, businessId);
        int span = Math.max(1, Math.min(months, MAX_MONTHS));
        List<BankAccount> owned = accounts.findByBusinessIdOrderByCreatedAt(businessId);
        BigDecimal balance = owned.stream().map(BankAccount::getBalance).reduce(BigDecimal.ZERO, BigDecimal::add);
        YearMonth current = YearMonth.now(clock.withZone(ATHENS));
        YearMonth first = current.minusMonths(span - 1L);
        List<PostingRepository.Flow> flows = owned.isEmpty() ? List.of()
            : postings.flowsOf(owned.stream().map(BankAccount::getId).toList(), startOf(first));
        return new CashFlow(balance, byMonth(balance, flows, first, current));
    }

    /** Buckets the movements into calendar months from {@code first} to {@code current}. */
    static List<Month> byMonth(BigDecimal balance, List<PostingRepository.Flow> flows, YearMonth first, YearMonth current) {
        List<Month> result = new ArrayList<>();
        for (YearMonth month = first; !month.isAfter(current); month = month.plusMonths(1)) {
            Instant from = startOf(month);
            Instant to = startOf(month.plusMonths(1));
            BigDecimal income = BigDecimal.ZERO;
            BigDecimal expenses = BigDecimal.ZERO;
            BigDecimal later = BigDecimal.ZERO;
            for (PostingRepository.Flow flow : flows) {
                if (!flow.bookedAt().isBefore(to)) {
                    later = later.add(flow.amount());
                } else if (!flow.bookedAt().isBefore(from)) {
                    if (flow.amount().signum() < 0) {
                        expenses = expenses.subtract(flow.amount());
                    } else if (flow.kind() != EntryKind.LOAN_DISBURSEMENT) {
                        income = income.add(flow.amount());
                    }
                }
            }
            // Today's balance less everything booked after the month ended is what the month ended on
            result.add(new Month(month, income, expenses, balance.subtract(later)));
        }
        return result;
    }

    private static Instant startOf(YearMonth month) {
        return month.atDay(1).atStartOfDay(ATHENS).toInstant();
    }
}
