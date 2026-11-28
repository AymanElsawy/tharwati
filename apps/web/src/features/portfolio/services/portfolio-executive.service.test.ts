import { describe, expect, it, vi } from "vitest"

import type { AccountBalance } from "@/features/account-balances/types/account-balance"
import type { HoldingDetails } from "@/features/holdings/types/holding"
import { NetWorthService } from "@/features/net-worth/services/net-worth.service"
import { PortfolioExecutiveService } from "@/features/portfolio/services/portfolio-executive.service"
import type {
  HoldingValuationResult,
  PortfolioValuationResult,
  PortfolioValuationSource,
} from "@/features/portfolio-valuation/types/portfolio-valuation"
import { ExchangeRateError } from "@/services/exchange-rates"

function sourceHolding(
  id: string,
  accountId: string,
  accountName: string,
): HoldingDetails {
  return {
    id,
    user_id: "user-a",
    account_id: accountId,
    asset_id: `asset-${id}`,
    quantity: "1",
    average_cost: "100",
    total_cost_basis: "100",
    cost_currency_code: "SAR",
    notes: null,
    created_at: "2026-07-01T00:00:00Z",
    updated_at: "2026-07-01T00:00:00Z",
    asset: {
      id: `asset-${id}`,
      name: `Asset ${id}`,
      symbol: id.toUpperCase(),
      asset_type_code: id === "one" ? "stock" : "etf",
      currency_code: "SAR",
      canonical_quantity_unit: "shares",
    },
    account: {
      id: accountId,
      name: accountName,
      currency_code: "SAR",
    },
  }
}

function valuedHolding(
  holding: HoldingDetails,
  marketValue: string,
): HoldingValuationResult {
  return {
    holdingId: holding.id,
    assetId: holding.asset.id,
    symbol: holding.asset.symbol,
    assetName: holding.asset.name,
    assetType: holding.asset.asset_type_code,
    quantity: holding.quantity,
    averageCost: holding.average_cost,
    costBasisNative: holding.total_cost_basis,
    costBasisCurrency: "SAR",
    marketPrice: marketValue,
    marketPriceCurrency: "SAR",
    marketPriceTimestamp: "2026-07-26T12:00:00Z",
    marketPriceSource: "manual",
    marketValueNative: marketValue,
    unrealizedGainLossNative: "0",
    unrealizedReturnPercent: "0",
    marketValueBase: marketValue,
    costBasisBase: holding.total_cost_basis,
    unrealizedGainLossBase: "0",
    baseCurrency: "SAR",
    missingMarketPrice: false,
    missingExchangeRate: [],
    stalePrice: false,
  }
}

function valuation(
  source: PortfolioValuationSource,
): PortfolioValuationResult {
  const holdings = source.holdings.map((holding, index) =>
    valuedHolding(holding, index === 0 ? "600" : "400"),
  )
  return {
    baseCurrency: "SAR",
    holdings,
    totalMarketValueBase:
      holdings.length === 0
        ? "0"
        : holdings.length === 1
          ? holdings[0].marketValueBase
          : "1000",
    totalCostBasisBase:
      holdings.length === 0 ? "0" : `${holdings.length * 100}`,
    totalUnrealizedGainLossBase: "0",
    totalUnrealizedReturnPercent: "0",
    valuedHoldingsCount: holdings.length,
    missingPriceHoldings: [],
    missingExchangeRatePairs: [],
    completenessStatus: "complete",
  }
}

function balance(accountId: string, options: Partial<AccountBalance> = {}): AccountBalance {
  return {
    accountId,
    accountName: accountId,
    accountTypeCode: "brokerage",
    currencyCode: "SAR",
    isActive: true,
    openingBalance: "999",
    ledgerEffect: "-974",
    currentBalance: "25",
    ...options,
  }
}

function createService(
  balances: AccountBalance[],
  holdings: HoldingDetails[],
  calculate = valuation,
) {
  const rates = {
    resolveCurrentRate: vi.fn(async () => {
      throw new ExchangeRateError({ code: "rate_unavailable", message: "Test FX unavailable" })
    }),
  }
  const valueHoldings = vi.fn(async (source: PortfolioValuationSource) => calculate(source))
  const service = new PortfolioExecutiveService(
    { getSource: async () => ({ baseCurrency: "SAR", holdings }) },
    { calculate: valueHoldings },
    { getEligibleWealthCashBalances: async () => balances },
    new NetWorthService(rates),
    { getRecentPostedTransactions: async () => [] },
  )
  return { service, valueHoldings, rates }
}

describe("PortfolioExecutiveService", () => {
  it("builds one synchronized executive summary from scoped portfolio data", async () => {
    const holdings = [
      sourceHolding("one", "account-a", "Brokerage A"),
      sourceHolding("two", "account-b", "Brokerage B"),
    ]
    const repository = {
      getSource: vi.fn(async () => ({
        baseCurrency: "SAR",
        holdings,
      })),
    }
    const calculator = {
      calculate: vi.fn(async (input: PortfolioValuationSource) =>
        valuation(input),
      ),
    }
    const balances: AccountBalance[] = [
      {
        accountId: "account-a",
        accountTypeCode: "brokerage",
        accountName: "Brokerage A",
        currencyCode: "SAR",
        isActive: true,
        openingBalance: "1000",
        ledgerEffect: "-800",
        currentBalance: "200",
      },
      {
        accountId: "account-b",
        accountTypeCode: "brokerage",
        accountName: "Brokerage B",
        currencyCode: "SAR",
        isActive: true,
        openingBalance: "500",
        ledgerEffect: "0",
        currentBalance: "500",
      },
    ]
    const balanceReader = {
      getEligibleWealthCashBalances: vi.fn(async () => balances),
    }
    const netWorth = {
      calculate: vi.fn(async ({ accounts }) => ({
        cashAssets:
          accounts.length === 1 ? accounts[0].balance : "700",
      })),
    }
    const service = new PortfolioExecutiveService(
      repository,
      calculator,
      balanceReader,
      netWorth,
      { getRecentPostedTransactions: async () => [] },
    )

    const result = await service.load("account-a")

    expect(calculator.calculate).toHaveBeenCalledWith({
      baseCurrency: "SAR",
      holdings: [holdings[0]],
    })
    expect(netWorth.calculate).toHaveBeenCalledWith(
      expect.objectContaining({
        accounts: [
          {
            accountId: "account-a",
            balance: "200",
            currencyCode: "SAR",
          },
        ],
      }),
    )
    expect(result.activeScopeId).toBe("account-a")
    expect(result.value.openHoldingsCount).toBe(1)
    expect(result.scopeOptions.map((scope) => scope.id)).toEqual([
      "account-a",
      "account-b",
    ])
    expect(result.health.score).not.toBeNull()
  })

  it("returns explicit empty executive states without inventing values", async () => {
    const service = new PortfolioExecutiveService(
      {
        getSource: async () => ({ baseCurrency: "SAR", holdings: [] }),
      },
      {
        calculate: async (input: PortfolioValuationSource) =>
          valuation(input),
      },
      { getEligibleWealthCashBalances: async () => [] },
      { calculate: async () => ({ cashAssets: "0" }) },
      { getRecentPostedTransactions: async () => [] },
    )

    const result = await service.load()

    expect(result.isEmpty).toBe(true)
    expect(result.health.score).toBeNull()
    expect(result.insights).toEqual([])
  })

  it("offers cash-only Brokerage accounts and uses their projected balance for Current Value", async () => {
    const { service } = createService(
      [
        balance("brokerage", { currentBalance: "0" }),
        balance("cash-only", { currentBalance: "9007199254740993.1" }),
      ],
      [sourceHolding("one", "brokerage", "brokerage")],
    )
    const all = await service.load()
    expect(all.scopeOptions.map(({ id }) => id)).toEqual(["brokerage", "cash-only"])
    expect(all.value).toMatchObject({
      marketValue: "600",
      availableCash: "9007199254740993.1",
      currentValue: "9007199254741593.1",
    })
    expect(all.analysis.allocation).toMatchObject([{ id: "stock", value: "600", percentage: "100" }])

    const cashOnly = await service.load("cash-only")
    expect(cashOnly.activeScopeId).toBe("cash-only")
    expect(cashOnly.isEmpty).toBe(true)
    expect(cashOnly.value).toMatchObject({
      marketValue: "0",
      availableCash: "9007199254740993.1",
      currentValue: "9007199254740993.1",
      unrealizedReturnPercent: null,
    })
    expect(cashOnly.analysis.allocation).toEqual([])
    expect(cashOnly.evidence.custody).toMatchObject([{
      accountId: "cash-only",
      investmentValueBase: "0",
      totalContributionBase: "9007199254740993.1",
      holdingCount: 0,
    }])
  })

  it("excludes Cash, Bank, inactive Brokerage accounts, and non-positive holdings", async () => {
    const brokerageHolding = sourceHolding("one", "brokerage", "brokerage")
    const { service, valueHoldings, rates } = createService(
      [
        balance("brokerage"),
        balance("cash", { accountTypeCode: "cash", currencyCode: "USD" }),
        balance("bank", { accountTypeCode: "bank", currencyCode: "USD" }),
        balance("inactive", { isActive: false, currencyCode: "USD" }),
      ],
      [
        brokerageHolding,
        { ...sourceHolding("closed", "brokerage", "brokerage"), quantity: "0" },
        sourceHolding("two", "inactive", "inactive"),
        sourceHolding("three", "bank", "bank"),
      ],
    )
    const result = await service.load("inactive")
    expect(result.activeScopeId).toBeNull()
    expect(result.scopeOptions.map(({ id }) => id)).toEqual(["brokerage"])
    expect(valueHoldings).toHaveBeenCalledWith({ baseCurrency: "SAR", holdings: [brokerageHolding] })
    expect(rates.resolveCurrentRate).not.toHaveBeenCalled()
    expect(result.value).toMatchObject({ availableCash: "25", currentValue: "625" })
    expect(result.evidence.custody).toMatchObject([{ accountId: "brokerage" }])
    expect(result.analysis.allocation.map(({ id }) => id)).toEqual(["stock"])
  })

  it("preserves complete securities values when Brokerage cash FX is unavailable", async () => {
    const { service } = createService(
      [balance("brokerage"), balance("foreign-cash", { currencyCode: "USD" })],
      [sourceHolding("one", "brokerage", "brokerage")],
    )
    const result = await service.load()
    expect(result.value).toMatchObject({
      availableCash: null,
      currentValue: null,
      marketValue: "600",
      costBasis: "100",
      unrealizedGainLoss: "500",
      unrealizedReturnPercent: "500",
    })
    expect(result.analysis.allocation).toMatchObject([{ id: "stock", percentage: "100" }])
    expect(result.completenessStatus).toBe("complete")
    expect(result.missingData.exchangeRateCount).toBe(1)
    expect(result.health.factors.map(({ id }) => id)).not.toContain("cash")
    expect(result.evidence.custody).toMatchObject([
      { accountId: "brokerage", totalContributionBase: "625", percentage: null },
      { accountId: "foreign-cash", investmentValueBase: "0", projectedCashBase: null,
        totalContributionBase: null, dataQuality: "missing_fx" },
    ])
  })

  it.each(["cost basis", "market value"] as const)(
    "preserves only complete summary metrics when %s FX is missing on one holding",
    async (missingMetric) => {
      const missingCost = missingMetric === "cost basis"
      const missingPair = { sourceCurrencyCode: "USD", destinationCurrencyCode: "SAR" }
      const { service } = createService(
        [balance("brokerage")],
        [sourceHolding("one", "brokerage", "brokerage"), sourceHolding("two", "brokerage", "brokerage")],
        (source) => {
          const result = valuation(source)
          return {
            ...result,
            holdings: [
              {
                ...result.holdings[0],
                costBasisBase: missingCost ? null : "100",
                marketValueBase: missingCost ? "600" : null,
                missingExchangeRate: [missingPair],
              },
              result.holdings[1],
            ],
            totalCostBasisBase: missingCost ? "100" : "200",
            totalMarketValueBase: missingCost ? "1000" : "400",
            missingExchangeRatePairs: [missingPair],
            completenessStatus: "partial",
          }
        },
      )
      const result = await service.load()
      expect(result.completenessStatus).toBe("partial")
      expect(result.value).toMatchObject({
        availableCash: "25",
        currentValue: missingCost ? "1025" : null,
        marketValue: missingCost ? "1000" : null,
        costBasis: missingCost ? null : "200",
        unrealizedGainLoss: null,
        unrealizedReturnPercent: null,
        valuedHoldingsCount: 1,
      })
      expect(result.analysis.allocation).toHaveLength(missingCost ? 2 : 0)
      expect(result.evidence.custody[0]).toMatchObject({
        investmentValueBase: missingCost ? "1000" : null,
        projectedCashBase: "25",
        totalContributionBase: missingCost ? "1025" : null,
      })
    },
  )
})
