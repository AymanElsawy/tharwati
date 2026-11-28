import { accountBalancesService } from "@/features/account-balances/services/account-balances.service"
import type { AccountBalance } from "@/features/account-balances/types/account-balance"
import { generateWealthInsights } from "@/features/insights/engine/wealth-insight.engine"
import type { WealthInsightSnapshot } from "@/features/insights/types/wealth-insight"
import { netWorthService } from "@/features/net-worth/services/net-worth.service"
import { portfolioValuationRepository } from "@/features/portfolio-valuation/repositories/portfolio-valuation.repository"
import { portfolioValuationService } from "@/features/portfolio-valuation/services/portfolio-valuation.service"
import { portfolioAnalysisService } from "@/features/portfolio/services/portfolio-analysis.service"
import { portfolioEvidenceService } from "@/features/portfolio/services/portfolio-evidence.service"
import {
  dashboardRepository,
  type DashboardRepositoryContract,
} from "@/features/dashboard/repositories/dashboard.repository"
import type {
  HoldingValuationResult,
  PortfolioValuationRepositoryContract,
  PortfolioValuationResult,
  PortfolioValuationSource,
} from "@/features/portfolio-valuation/types/portfolio-valuation"
import type {
  PortfolioExecutiveViewModel,
  PortfolioHealthFactor,
  PortfolioHealthStatus,
  PortfolioScopeOption,
} from "@/features/portfolio/types/portfolio-executive"
import {
  calculateGroupedMarketValueAllocation,
  compareDecimals,
  isOpenQuantity,
} from "@/lib/financial-calculations"
import {
  addDecimals,
  divideDecimals,
  multiplyDecimals,
  subtractDecimals,
} from "@/lib/financial-calculations/decimal"
import type { GroupedMarketValueAllocation } from "@/lib/financial-calculations/types"
import type { Decimal } from "@/lib/supabase/types"

interface AccountBalanceReader {
  getEligibleWealthCashBalances(): Promise<AccountBalance[]>
}

interface PortfolioCalculator {
  calculate(source: PortfolioValuationSource): Promise<PortfolioValuationResult>
}

interface NetWorthCalculator {
  calculate(source: {
    baseCurrency: string
    accounts: Array<{
      accountId: string
      balance: Decimal
      currencyCode: string
    }>
  }): Promise<{
    cashAssets: Decimal
    missingCurrencyPairs?: Array<{
      sourceCurrencyCode: string
      destinationCurrencyCode: string
    }>
    fxRates?: PortfolioValuationResult["fxRates"]
  }>
}

type Allocation = {
  allocations: GroupedMarketValueAllocation[]
}

function largestAllocation(
  allocation: Allocation | null
): GroupedMarketValueAllocation | null {
  if (!allocation || allocation.allocations.length === 0) return null
  return allocation.allocations.reduce((largest, current) =>
    compareDecimals(
      current.allocationPercentage,
      largest.allocationPercentage
    ) === 1
      ? current
      : largest
  )
}

function allocationFor(
  inputs: Array<{
    group: string
    marketValue: Decimal
    currencyCode: string
  }>
): Allocation | null {
  return inputs.length === 0
    ? null
    : calculateGroupedMarketValueAllocation(inputs)
}

function scoreStatus(score: number): PortfolioHealthFactor["status"] {
  if (score >= 80) return "good"
  if (score >= 60) return "info"
  return "warning"
}

function thresholdScore(
  value: Decimal,
  healthyMaximum: Decimal,
  warningMaximum: Decimal
): number {
  if (compareDecimals(value, healthyMaximum) !== 1) return 90
  if (compareDecimals(value, warningMaximum) !== 1) return 65
  return 40
}

function overallHealthStatus(score: number): PortfolioHealthStatus {
  if (score >= 85) return "strong"
  if (score >= 70) return "healthy"
  if (score >= 50) return "needs_attention"
  return "at_risk"
}

function latestTimestamp(holdings: HoldingValuationResult[]): string {
  return (
    holdings
      .flatMap((holding) =>
        holding.marketPriceTimestamp ? [holding.marketPriceTimestamp] : []
      )
      .sort((left, right) => right.localeCompare(left))[0] ??
    new Date().toISOString()
  )
}

export class PortfolioExecutiveService {
  private readonly portfolioRepository: PortfolioValuationRepositoryContract
  private readonly portfolioCalculator: PortfolioCalculator
  private readonly balances: AccountBalanceReader
  private readonly netWorthCalculator: NetWorthCalculator
  private readonly activities: DashboardRepositoryContract

  constructor(
    portfolioRepository: PortfolioValuationRepositoryContract = portfolioValuationRepository,
    portfolioCalculator: PortfolioCalculator = portfolioValuationService,
    balances: AccountBalanceReader = accountBalancesService,
    netWorthCalculator: NetWorthCalculator = netWorthService,
    activities: DashboardRepositoryContract = dashboardRepository
  ) {
    this.portfolioRepository = portfolioRepository
    this.portfolioCalculator = portfolioCalculator
    this.balances = balances
    this.netWorthCalculator = netWorthCalculator
    this.activities = activities
  }

  async load(
    activeScopeId: string | null = null
  ): Promise<PortfolioExecutiveViewModel> {
    const [source, allBalances, recentActivity] = await Promise.all([
      this.portfolioRepository.getSource(),
      this.balances.getEligibleWealthCashBalances(),
      this.activities.getRecentPostedTransactions(40),
    ])
    const brokerageBalances = allBalances.filter(
      (balance) => balance.isActive && balance.accountTypeCode === "brokerage",
    )
    const scopeOptions: PortfolioScopeOption[] = brokerageBalances
      .map(({ accountId, accountName }) => ({ id: accountId, name: accountName }))
      .sort((left, right) => left.name.localeCompare(right.name))
    const scopeId = scopeOptions.some((scope) => scope.id === activeScopeId)
      ? activeScopeId
      : null
    const scopedBalances = scopeId
      ? brokerageBalances.filter((balance) => balance.accountId === scopeId)
      : brokerageBalances
    const scopedAccountIds = new Set(scopedBalances.map(({ accountId }) => accountId))
    const scopedHoldings = source.holdings.filter(
      (holding) => scopedAccountIds.has(holding.account.id) && isOpenQuantity(holding.quantity),
    )
    const [valuation, cashValuations] = await Promise.all([
      this.portfolioCalculator.calculate({
        baseCurrency: source.baseCurrency,
        holdings: scopedHoldings,
      }),
      Promise.all(scopedBalances.map(async ({ accountId, currentBalance, currencyCode }) => ({
        accountId,
        ...await this.netWorthCalculator.calculate({
          baseCurrency: source.baseCurrency,
          accounts: [{ accountId, balance: currentBalance, currencyCode }],
        }),
      }))),
    ])
    const perAccountCash = new Map(cashValuations.map(
      ({ accountId, cashAssets, missingCurrencyPairs }) =>
        [accountId, missingCurrencyPairs?.length ? null : cashAssets] as const,
    ))
    const availableCash = [...perAccountCash.values()].reduce<Decimal | null>(
      (total, cash) => total === null || cash === null ? null : addDecimals(total, cash),
      "0",
    )
    const marketValue = valuation.holdings.every(({ marketValueBase }) => marketValueBase !== null)
      ? valuation.totalMarketValueBase
      : null
    const costBasis = valuation.holdings.every(({ costBasisBase }) => costBasisBase !== null)
      ? valuation.totalCostBasisBase
      : null
    const currentValue = marketValue === null || availableCash === null
      ? null
      : addDecimals(marketValue, availableCash)
    const unrealizedGainLoss = marketValue === null || costBasis === null
      ? null
      : subtractDecimals(marketValue, costBasis)
    const returnRatio = unrealizedGainLoss !== null && costBasis !== null && compareDecimals(costBasis, "0") === 1
      ? divideDecimals(unrealizedGainLoss, costBasis)
      : null
    const fullyValuedCount = valuation.holdings.filter(
      ({ marketValueBase, costBasisBase }) => marketValueBase !== null && costBasisBase !== null,
    ).length
    const completenessStatus = fullyValuedCount === scopedHoldings.length
      ? "complete"
      : fullyValuedCount > 0 ? "partial" : "unavailable"
    const missingPairs = new Set(
      [
        ...valuation.missingExchangeRatePairs,
        ...cashValuations.flatMap(({ missingCurrencyPairs }) => missingCurrencyPairs ?? []),
      ].map(({ sourceCurrencyCode, destinationCurrencyCode }) =>
        `${sourceCurrencyCode}/${destinationCurrencyCode}`,
      ),
    )
    const fxRates = new Map(
      [...(valuation.fxRates ?? []), ...cashValuations.flatMap((cash) => cash.fxRates ?? [])]
        .map((rate) => [`${rate.sourceCurrencyCode}/${rate.destinationCurrencyCode}`, rate]),
    )

    const valuedHoldings = valuation.holdings.filter(
      (
        holding
      ): holding is HoldingValuationResult & {
        marketValueBase: Decimal
      } => holding.marketValueBase !== null && compareDecimals(holding.marketValueBase, "0") === 1
    )
    const categoryAllocation = allocationFor(
      valuedHoldings.map((holding) => ({
        group: holding.assetType,
        marketValue: holding.marketValueBase,
        currencyCode: source.baseCurrency,
      })),
    )
    const holdingAllocation = allocationFor(
      valuedHoldings.map((holding) => ({
        group: holding.holdingId,
        marketValue: holding.marketValueBase,
        currencyCode: source.baseCurrency,
      }))
    )
    const currencyAllocation = allocationFor(
      valuedHoldings.map((holding) => ({
        group:
          holding.marketPriceCurrency?.toUpperCase() ??
          holding.costBasisCurrency.toUpperCase(),
        marketValue: holding.marketValueBase,
        currencyCode: source.baseCurrency,
      }))
    )
    const largestHolding = largestAllocation(holdingAllocation)
    const largestCategory = largestAllocation(categoryAllocation)
    const largestCurrency = largestAllocation(currencyAllocation)
    const largestHoldingDetails = largestHolding
      ? valuation.holdings.find(
          (holding) => holding.holdingId === largestHolding.group
        )
      : null
    // Brokerage cash share is separate from the securities allocation.
    const cashRatio = availableCash === null || currentValue === null
      ? null
      : compareDecimals(availableCash, "0") === 1
        ? divideDecimals(availableCash, currentValue)
        : "0"
    const cashPercent = cashRatio === null ? null : multiplyDecimals(cashRatio, "100")
    const categoryCount = categoryAllocation?.allocations.length ?? 0
    const diversificationScore =
      categoryCount >= 4
        ? 90
        : categoryCount === 3
          ? 80
          : categoryCount === 2
            ? 60
            : 35
    const concentrationScore = largestHolding
      ? thresholdScore(largestHolding.allocationPercentage, "25", "40")
      : 0
    const allocationScore = largestCategory
      ? thresholdScore(largestCategory.allocationPercentage, "45", "65")
      : 0
    const cashScore = cashPercent === null
      ? null
      : availableCash !== null && compareDecimals(availableCash, "0") === -1
        ? 30
        : compareDecimals(cashPercent, "40") === 1
          ? 45
          : compareDecimals(cashPercent, "30") === 1
            ? 65
            : 90
    const currencyScore = largestCurrency
      ? thresholdScore(largestCurrency.allocationPercentage, "50", "70")
      : 0
    const missingDataScore =
      completenessStatus === "complete"
        ? 100
        : completenessStatus === "partial"
          ? 45
          : 10
    const factorScores = [
      ["diversification", diversificationScore],
      ["concentration", concentrationScore],
      ["allocation", allocationScore],
      ...(cashScore === null ? [] : [["cash", cashScore] as const]),
      ["currency", currencyScore],
      ["missing_data", missingDataScore],
    ] as const
    const factors: PortfolioHealthFactor[] = factorScores.map(
      ([id, score]) => ({
        id,
        score,
        status: scoreStatus(score),
      })
    )
    const healthScore =
      scopedHoldings.length === 0
        ? null
        : Math.round(
            factors.reduce((total, factor) => total + factor.score, 0) /
              factors.length
          )

    const insightSnapshot: WealthInsightSnapshot = {
      ...(cashPercent === null ? {} : {
        allocation: { cashPercent, preferredCashMaximumPercent: "30" },
      }),
      ...(largestHolding && largestHoldingDetails
        ? {
            concentration: {
              holdingName: largestHoldingDetails.assetName,
              holdingPercent: largestHolding.allocationPercentage,
              warningThresholdPercent: "25",
            },
          }
        : {}),
      ...(largestCurrency
        ? {
            currencyExposure: {
              currencyCode: largestCurrency.group,
              exposurePercent: largestCurrency.allocationPercentage,
              warningThresholdPercent: "60",
            },
          }
        : {}),
      missingData: {
        missingPriceCount: valuation.missingPriceHoldings.length,
        missingExchangeRateCount: missingPairs.size,
      },
    }
    const analysisHoldings = valuation.holdings.map((holding) => {
      const sourceHolding = scopedHoldings.find(
        (candidate) => candidate.id === holding.holdingId
      )
      if (!sourceHolding) {
        throw new Error("Unable to resolve portfolio analysis holding")
      }
      return {
        id: holding.holdingId,
        assetClass: holding.assetType,
        accountId: sourceHolding.account.id,
        currencyCode:
          holding.marketPriceCurrency?.toUpperCase() ??
          holding.costBasisCurrency.toUpperCase(),
        marketValueBase: holding.marketValueBase,
        name: holding.assetName,
        symbol: holding.symbol,
        missingMarketPrice: holding.missingMarketPrice,
      }
    })
    const accountNames = new Map(
      scopedBalances.map(({ accountId, accountName }) => [accountId, accountName]),
    )
    const evidenceHoldings = portfolioEvidenceService.buildHoldings(
      scopedHoldings,
      valuation.holdings
    )

    return {
      baseCurrency: source.baseCurrency,
      scopeOptions,
      activeScopeId: scopeId,
      updatedAt: latestTimestamp(valuation.holdings),
      completenessStatus,
      isEmpty: scopedHoldings.length === 0,
      value: {
        marketValue,
        costBasis,
        availableCash,
        currentValue,
        unrealizedGainLoss,
        unrealizedReturnPercent: returnRatio === null ? null : multiplyDecimals(returnRatio, "100"),
        performanceDirection:
          unrealizedGainLoss === null
            ? "unavailable"
            : compareDecimals(unrealizedGainLoss, "0") === 1
              ? "positive"
              : compareDecimals(unrealizedGainLoss, "0") === -1
                ? "negative"
                : "neutral",
        openHoldingsCount: scopedHoldings.length,
        valuedHoldingsCount: fullyValuedCount,
      },
      health: {
        score: healthScore,
        status:
          healthScore === null
            ? "unavailable"
            : overallHealthStatus(healthScore),
        factors,
      },
      insights: generateWealthInsights(insightSnapshot),
      missingData: {
        priceCount: valuation.missingPriceHoldings.length,
        exchangeRateCount: missingPairs.size,
      },
      fxRates: [...fxRates.values()],
      analysis: portfolioAnalysisService.build({
        holdings: analysisHoldings,
        baseCurrency: source.baseCurrency,
        accountNames,
        partial: marketValue === null,
      }),
      evidence: {
        holdings: evidenceHoldings,
        custody: portfolioEvidenceService.buildCustody({
          holdings: evidenceHoldings,
          balances: scopedBalances,
          cashBase: perAccountCash,
          baseCurrency: source.baseCurrency,
        }),
        activity: portfolioEvidenceService
          .buildActivity(recentActivity)
          .filter(
            (item) => item.accountIds.some((id) => scopedAccountIds.has(id))
          ),
      },
    }
  }
}

export const portfolioExecutiveService = new PortfolioExecutiveService()
