import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"

import { LanguageContext } from "@/i18n/context"
import { ar } from "@/i18n/ar/translations"
import { en } from "@/i18n/en/translations"
import { PortfolioPage } from "./PortfolioPage"

vi.mock("@/features/portfolio/hooks/usePortfolioExecutive", () => ({
  usePortfolioExecutive: () => ({
    portfolio: {
      baseCurrency: "USD",
      scopeOptions: [{ id: "cash-only", name: "Cash-only Brokerage" }],
      activeScopeId: "cash-only",
      completenessStatus: "complete",
      isEmpty: true,
      value: { availableCash: "25", currentValue: "25" },
      analysis: { allocation: [], isPartial: false },
      evidence: { holdings: [] },
    },
    error: null,
    isLoading: false,
    isUpdating: false,
    setActiveScopeId: vi.fn(),
    refresh: vi.fn(),
    analysis: {
      selection: {},
      risks: [],
      activeDimension: null,
      highlightedHealthFactor: null,
      selectAssetClass: vi.fn(),
      selectDimension: vi.fn(),
      selectExposure: vi.fn(),
      selectRisk: vi.fn(),
    },
    evidence: {
      holdings: [],
      custody: [{
        accountId: "cash-only",
        accountName: "Cash-only Brokerage",
        accountType: "brokerage",
        accountCurrency: "USD",
        investmentValueBase: "0",
        projectedCashOriginal: "25",
        projectedCashBase: "25",
        totalContributionBase: "25",
        holdingCount: 0,
        percentage: "100",
        dataQuality: "complete",
      }],
      activity: [],
      filters: {
        holdingSearch: "",
        holdingAccountId: null,
        holdingAssetClass: null,
        holdingSort: "asset",
        holdingSortDirection: "asc",
        activityType: null,
        activityAccountId: null,
        hasInherited: false,
      },
      setHoldingSearch: vi.fn(),
      setHoldingAccountId: vi.fn(),
      setHoldingAssetClass: vi.fn(),
      toggleHoldingSort: vi.fn(),
      setActivityType: vi.fn(),
      setActivityAccountId: vi.fn(),
      holdingDetailId: null,
      setHoldingDetailId: vi.fn(),
      transactionDetailId: null,
      setTransactionDetailId: vi.fn(),
    },
  }),
}))

vi.mock("@/features/portfolio/components/PortfolioAttentionSummary", () => ({ PortfolioAttentionSummary: () => null }))
vi.mock("@/features/portfolio/components/PortfolioAllocationExplorer", () => ({ PortfolioAllocationExplorer: () => null }))
vi.mock("@/features/portfolio/components/PortfolioAnalysisContextBar", () => ({ PortfolioAnalysisContextBar: () => null }))
vi.mock("@/features/portfolio/components/PortfolioDiversificationAnalysis", () => ({ PortfolioDiversificationAnalysis: () => null }))
vi.mock("@/features/portfolio/components/PortfolioExecutiveError", () => ({ PortfolioExecutiveError: () => null }))
vi.mock("@/features/portfolio/components/PortfolioExecutiveSkeleton", () => ({ PortfolioExecutiveSkeleton: () => null }))
vi.mock("@/features/portfolio/components/PortfolioHealth", () => ({ PortfolioHealth: () => null }))
vi.mock("@/features/portfolio/components/PortfolioRecommendedActions", () => ({ PortfolioRecommendedActions: () => null }))
vi.mock("@/features/portfolio/components/PortfolioRiskConcentration", () => ({ PortfolioRiskConcentration: () => null }))
vi.mock("@/features/portfolio/components/PortfolioActivity", () => ({ PortfolioActivity: () => null }))
vi.mock("@/features/portfolio/components/PortfolioHoldingDetail", () => ({ PortfolioHoldingDetail: () => null }))

describe("PortfolioPage read-only boundary", () => {
  it("renders its live holdings section without an Add Investment CTA", () => {
    const html = renderToStaticMarkup(
      <LanguageContext.Provider
        value={{
          language: "en",
          direction: "ltr",
          setLanguage: vi.fn(),
          t: (key) => key === "investment.primaryAction" ? "Add Investment" : key,
        }}
      >
        <MemoryRouter initialEntries={["/portfolio#portfolio-holdings-title"]}>
          <PortfolioPage />
        </MemoryRouter>
      </LanguageContext.Provider>,
    )

    expect(html).not.toContain("Add Investment")
    expect(html).not.toContain('href="/assets"')
  })

  it.each([
    ["en", "ltr", en, "All Brokerage Accounts"],
    ["ar", "rtl", ar, "جميع حسابات الوساطة"],
  ] as const)("renders the %s Brokerage scope and cash-only totals", (language, direction, copy, scope) => {
    const html = renderToStaticMarkup(
      <LanguageContext.Provider value={{ language, direction, setLanguage: vi.fn(), t: (key) => copy[key] }}>
        <MemoryRouter>
          <PortfolioPage />
        </MemoryRouter>
      </LanguageContext.Provider>,
    )

    expect(html).toContain(scope)
    expect(html).toContain("Cash-only Brokerage")
    expect(html).toContain(copy["portfolio.empty.title"])
    expect(html).toContain(copy["portfolio.value.availableCash"])
    expect(html).toContain(copy["portfolio.value.currentValue"])
    const custody = html.split('aria-labelledby="portfolio-custody-title"')[1].split("</section>")[0]
    expect(custody.split(`${copy["accountType.brokerage"]} · USD`)).toHaveLength(3)
    expect(custody).not.toContain("brokerage ·")
  })
})
