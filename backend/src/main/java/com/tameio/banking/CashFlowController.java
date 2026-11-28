package com.tameio.banking;

import com.tameio.platform.security.CurrentUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@Tag(name = "Accounts")
@RestController
@PreAuthorize("hasRole('BUSINESS')")
@RequiredArgsConstructor
class CashFlowController {

    private static final String DEFAULT_MONTHS = "12";

    private final CashFlowService service;

    @Operation(summary = "Money in and out month by month, and the balance at each month's end (up to 24 months)")
    @GetMapping("/api/v1/businesses/{businessId}/cash-flow")
    CashFlowService.CashFlow cashFlow(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID businessId,
                                      @RequestParam(defaultValue = DEFAULT_MONTHS) int months) {
        return service.cashFlow(CurrentUser.from(jwt), businessId, months);
    }
}
