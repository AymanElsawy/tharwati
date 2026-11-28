# Portfolio Analysis

## Purpose and status

Portfolio Analysis is Tharwati's specialized read-only Brokerage/securities
analysis. It aggregates the authenticated user's Brokerage accounts and
positive open holdings so the user can understand portfolio value, cost,
performance, completeness, and allocation in one place.

`docs/wealth-analysis.md` defines the parent analysis architecture and shared
navigation contract. This document defines only its Brokerage/securities child.

The existing web Portfolio page is available at the protected `/portfolio`
route. Under the Wealth Analysis architecture it is a child analysis page, not
the primary analysis destination. It is implemented in
`apps/web/src/pages/PortfolioPage.tsx` and `apps/web/src/features/portfolio/`.
Flutter provides the Portfolio domain, repository, decimal-safe valuation,
race-safe controller, and mobile-first UI under
`apps/mobile/lib/portfolio/`. The mobile
top-level destination is Analysis / التحليل; Dashboard Portfolio Allocation
opens the Portfolio Analysis child page, and the Wealth Analysis Brokerage row
opens the same page. Web Wealth Analysis P0
already links its Brokerage asset-class card to this `/portfolio` child route.

The Mobile Portfolio MVP is read-only. Trading and dividend mutations remain in
the existing Brokerage account and holding detail flows under Accounts.

The data foundation loads every active Brokerage account (including cash-only accounts),
positive holdings and assets, ledger-projected Available Cash, current market
prices, and current FX evidence. It exposes nullable aggregate values, coverage,
staleness, unavailable price/FX metadata, securities allocation, and holdings
grouped by account. The page presents those domain outputs without recalculating
financial values in widgets.

## Product boundary

The portfolio includes only securities held through accounts whose
`account_type_code` is `brokerage`:

- all active Brokerage accounts when the scope is All Brokerage Accounts;
- one selected active Brokerage account when an account scope is selected;
- positive open holdings only;
- each holding's stored cost basis and current market valuation;
- the selected Brokerage account's ledger-projected Available Cash where an
  account Current Value is shown, or the sum of eligible Brokerage balances in
  the all-account scope.

Gold and Silver are not securities holdings and remain in the Accounts metal
architecture. They must not appear in Portfolio totals, allocation, filters, or
holdings.

Cash, Bank, Real Estate, Business, and Other accounts are also outside the
Portfolio. Cash held inside a Brokerage account is relevant only to that
Brokerage account's Current Value; it is not a security holding and does not
contribute to securities allocation, cost basis, or unrealized performance.

## Shared navigation contract

Wealth Analysis is the primary analysis destination. Portfolio Analysis is its
Brokerage/securities-specific child and is not a mobile top-level tab. Web may
keep `/portfolio` as the child page route, but should not present Portfolio as
the primary cross-asset analysis destination.

On web, Dashboard Portfolio Allocation opens `/portfolio`. On mobile, the same
Brokerage-only Dashboard preview opens the separate Portfolio Analysis page.
Wealth Analysis also links to Portfolio Analysis from its Brokerage asset class.
These entry points do not create a separate valuation path: they retain their
existing allocation data and only navigate to the specialized analysis.

Portfolio remains read-only on both platforms. Buy, Sell, Dividend, Reinvest,
Correct, and Reverse actions remain in Brokerage Account and Holding details
under Accounts.

The Web Portfolio header and empty state expose no investment-mutation CTA.
Investment mutations belong exclusively to the supported Brokerage Account
Details flows under Accounts.

## Relationship to the current web page

The rich composition of the existing web `/portfolio` page becomes the
foundation for Wealth Analysis as defined in `docs/wealth-analysis.md`. It must
not be carried forward wholesale as Brokerage-only Portfolio Analysis.

Portfolio Analysis retains the Brokerage-specific parts of that implementation:

- Brokerage-account scope;
- securities market value, cost basis, unrealized gain/loss, return, and
  valuation coverage;
- securities allocation;
- holdings evidence and holding detail;
- Brokerage custody and Available Cash context.

Web builds the scope picker and custody rows from the active Brokerage
account roster. Cash-only accounts remain selectable and appear in custody
with zero invested value. A selection that is no longer active returns to All
Brokerage Accounts. Available Cash and Current Value remain visible when the
selected Brokerage accounts have no holdings.

Web's Brokerage cash share uses scoped Brokerage cash and Current Value for
its separate cash factor. The securities allocation uses only positive
holdings. Dashboard and Wealth Analysis retain their existing liquidity
definitions and sources.

The executive shell, overall value presentation, overall allocation pattern,
and one overall health presentation are adapted for cross-asset Wealth Analysis.
Per-section and per-asset-class health scores are deferred.

`PortfolioRecommendedActions` does not move to either analysis surface. Add
Investment, Buy, Sell, Dividend, Reinvest, and other write actions remain in
Accounts. `PortfolioActivity` is removed; transaction and activity history
remains in Brokerage Accounts and holdings.

## Mobile MVP

### Portfolio header and scope

The page provides:

- Portfolio Analysis title and concise read-only explanation;
- All Brokerage accounts as the default scope;
- one scope option per eligible Brokerage account;
- immediate reload/recalculation when the scope changes;
- last-updated and stale/unavailable context when supplied by the valuation
  source;
- pull-to-refresh or an equivalent explicit refresh action.

Scope changes affect every value, allocation group, coverage count, and holding
shown on the page. A selected account can navigate to its existing Brokerage
detail page.

### Portfolio summary

The summary shows, in the authenticated profile's base currency:

- total market value of positive holdings;
- total cost basis of those holdings;
- unrealized gain/loss;
- unrealized return percentage when a valid positive cost basis exists;
- valuation coverage as holdings with both market value and cost basis out of
  total holdings;
- a clear Complete, Partial, or Unavailable status.

Unavailable data is never displayed as zero. A legitimate calculated zero is
distinct from an unavailable value.

### Allocation

Allocation is securities-only and is calculated from positive holdings with a
valid market value in the profile base currency. It groups holdings using the
same stable asset-type mapping already used by the Dashboard portfolio
allocation:

- Stocks;
- ETFs;
- Bonds;
- Mutual funds;
- Cryptocurrency;
- Other.

Brokerage Available Cash is excluded from allocation. Gold, Silver, and every
non-Brokerage account type are excluded. Mobile shows allocation when every
in-scope holding has a base-currency market value, even if cost-basis FX is
unavailable. If any holding lacks a base-currency market value, the allocation
is unavailable.

Allocation percentages use decimal-safe arithmetic. The final displayed group
receives the rounding residual so the complete displayed allocation totals
exactly 100%.

### Holdings grouped by Brokerage account

The page groups positive open holdings by Brokerage account. Each group shows
the account name and currency and can open the existing Brokerage account
detail. Each holding row shows, when available:

- asset name and symbol;
- quantity and canonical unit;
- current price and price currency;
- cost basis;
- current market value in the profile base currency;
- unrealized gain/loss and return;
- stale or unavailable valuation state.

Portfolio holdings use the asset's existing display precision, while the
generic Brokerage Activity caption uses the shared eight-decimal display limit.
Both remove non-meaningful trailing zeros at the presentation boundary. Stored
decimal strings and valuation inputs remain unchanged.

A holding row navigates to the existing Flutter Brokerage holding detail. Portfolio
does not duplicate holding-detail presentation or mutation sheets.

## Financial rules

### Decimal safety

Money, prices, quantities, rates, cost basis, gain/loss, and percentages remain
decimal strings through repository, model, controller, and calculation layers.
Calculations use the shared `D` decimal helpers or equivalent reusable
decimal-safe functions. Native `double` must not calculate or aggregate
financial values; it is allowed only for final visual geometry such as chart
angles after the exact displayed values are established.

### Holding valuation

For each positive holding:

1. Resolve a usable current market price.
2. Calculate native market value as `quantity × current price`.
3. Convert market value and stored cost basis independently into the profile
   base currency using valid current FX data when currencies differ.
4. Calculate unrealized gain/loss as `market value − cost basis` only when both
   values are available in the same currency.
5. Calculate return as `gain/loss ÷ cost basis × 100` only when cost basis is
   positive.

No missing price, FX rate, conversion, or value is substituted with zero.

### Aggregate totals and completeness

The view model carries nullable totals and coverage metadata explicitly. A
fully valued holding has both market value and cost basis in the profile
base currency. The coverage status distinguishes:

- **Complete**: every in-scope positive holding is fully valued.
- **Partial**: some in-scope positive holdings are fully valued.
- **Unavailable**: holdings exist and none are fully valued.
- **Empty**: there are no positive open holdings in the selected scope.

If the implementation exposes a subtotal for valued holdings in a Partial
state, it must be labelled as partial and accompanied by explicit coverage. It
must never be presented as the complete portfolio total or compared against the
full cost basis to imply performance. An all-or-nothing nullable aggregate is
also valid and matches the current Flutter account-level behavior.

Web and Mobile evaluate each total independently. Invested market value requires a
market value for every in-scope holding. Total cost basis requires a converted
cost basis for every in-scope holding and remains available when quotes are
missing. Unrealized gain/loss requires both complete totals. Unrealized return
also requires a positive total cost basis. On Web, the securities allocation
is available when every holding has a base-currency market value. A missing
cash or cost-basis rate leaves this allocation available when market value is
complete.

### Price labels and retrieval time

Provider prices use **Latest available price**; **Previous close**, **Last-known
price · Stale**, **Manual price**, and **Price unavailable** remain distinct.
Web holding evidence and Mobile holding rows use these same EN/AR labels.
Web's price-time column is **Last retrieved**, showing only valid provider
`fetchedAt` values; unknown or invalid fetch times show a dash when other rows
have a retrieval time, and the column is omitted when none do. Holding detail
retrieval captions are omitted when that timestamp is absent. Legacy provider
effective timestamps are not presented as market time, and manual effective
times are not presented as retrieval times.

Mobile's non-stale status says **Valuation data is available**. Web's header says
**Valuation data loaded**, without displaying its legacy `updatedAt` as a market
or retrieval timestamp. Completeness and stale/FX states retain their existing
meaning. No backend type, cache, fallback, valuation or provider behavior changes.

### Stale and unavailable data

Stale prices remain visibly stale; they are not silently promoted to current.
Unavailable prices, FX rates, or conversions remain unavailable. A transport or
parsing failure produces an error state rather than cached-looking zeroes.

The server snapshot's `fresh`, `stale`, and `unavailable` meanings must be
preserved if the mobile implementation uses that source. If data is loaded
directly instead, the repository/view model must carry equivalent timestamp and
staleness metadata where the provider supplies it.

### Brokerage Current Value

When the Portfolio UI displays a Brokerage account's Current Value, it uses:

`Brokerage Current Value = Available Cash + current market value of positive holdings`

Available Cash comes from the existing ledger-projected Brokerage balance.
Current Value requires both Available Cash and the complete holdings market
value in the profile base currency. Available Cash is excluded from invested
market value and unrealized performance.

On Web, each account's projected balance is converted with the existing
current FX resolver. An unavailable cash conversion leaves aggregate Available
Cash and Current Value unavailable while complete holdings metrics stay
visible. A cash-only account's Current Value equals its converted Available
Cash.

## States and behavior

The mobile page implements:

- a first-load skeleton;
- a populated ready state;
- a refreshing/updating state that does not replace valid existing content;
- a no-Brokerage-account state with navigation to Accounts;
- an empty-holdings state for eligible Brokerage accounts;
- Partial and Unavailable valuation states with coverage explanation;
- a load/transport/parse error state;
- Retry and pull-to-refresh behavior;
- protection against a slower previous request overwriting a newer scope or
  refresh result;
- refresh after the shared in-process `DataChange` notification.

An empty portfolio is not an error. An account with Available Cash but no
positive holdings remains an empty securities portfolio; its cash may be shown
as account context but not as invested market value.

## Navigation

The Analysis destination occupies index 2 in `apps/mobile/lib/home_page.dart`
without changing the five-tab order. It opens Wealth Analysis. Portfolio
Analysis is pushed as a separate child page from either Wealth Analysis or the
Dashboard Portfolio Allocation preview; it does not occupy a bottom-navigation
destination.

On web, `/portfolio` remains a valid protected route for Portfolio Analysis.
Dashboard Portfolio Allocation opens that route. Any top-level web analysis
navigation should identify Wealth Analysis as the primary destination rather
than treating Portfolio as the cross-asset analysis page.

In the current web Portfolio composition, the read-only insight actions
"Review Concentration" and "See Holdings" link to
`/portfolio#portfolio-concentration` and
`/portfolio#portfolio-holdings-title`, respectively. The page scrolls to the
existing section after its asynchronous data load completes. There is no
top-level `/holdings` route.

- Account group/header → existing Brokerage account detail.
- Holding row → existing Brokerage holding detail for that account and asset.
- Empty no-account action → Accounts tab.

Portfolio supplies no Buy, Sell, Dividend, Reinvest, Correct, or Reverse controls.
Those actions remain reachable only from the existing Accounts Brokerage
surfaces and retain their current behavior.

## Expected Flutter architecture

The implementation should use a dedicated `apps/mobile/lib/portfolio/` feature
with clear read-only boundaries:

- `portfolio_page.dart`: page states, scope control, responsive composition, and
  navigation callbacks;
- `portfolio_controller.dart`: loading/updating state, active scope, stale-request
  protection, refresh, and `DataChange` subscription;
- `portfolio_repository.dart`: authenticated profile base currency, eligible
  Brokerage accounts, positive holdings, ledger-projected Available Cash, live
  prices, and required FX inputs;
- `portfolio_models.dart`: immutable source and view models with decimal strings,
  nullable values, freshness, missing-data details, and completeness;
- `portfolio_valuation.dart`: reusable pure decimal-safe holding and aggregate
  valuation functions;
- `widgets/`: summary, coverage, allocation, account group, holding row,
  skeleton, empty, and error presentation;
- `apps/mobile/lib/i18n/portfolio_copy.dart`: English/Arabic presentation catalog;
- focused repository, valuation, controller, localization, directionality, and
  widget tests.

Existing Brokerage `Asset`, `Holding`, and `MarketPrice` concepts should be
shared or extracted rather than duplicated. Existing account-level and Portfolio
valuation must use one reusable calculation contract so their availability and
decimal rules cannot drift. Mutation methods from `BrokerageRepository` and
`BrokerageController` must not be exposed through the Portfolio controller.

The Dashboard `dashboard-valuation` snapshot may be reused only for fields its
contract actually provides. Its current mobile model supplies per-account
current values and Brokerage allocation rows, but it does not provide the full
per-holding cost-basis, coverage, account grouping, and navigation evidence
required by this MVP. Web React components, hooks, and browser events are not
dependencies of the Flutter implementation.

No schema, RPC, or RLS change is implied by this MVP. Reads continue through the
existing authenticated, user-scoped contracts. A backend aggregation change,
if later chosen, requires an explicit contract and migration/Edge Function task
rather than silently changing this client specification.

## Localization and directionality

Web custody tables and compact cards use the shared Accounts translation
mapping for account-type labels.

All Portfolio presentation copy supports English and Arabic through the existing
`AppLanguageScope` catalog pattern. Arabic renders RTL and English renders LTR.

Money, prices, quantities, percentages, dates/times, asset symbols, currency
codes, exchange identifiers, and account identifiers render explicitly LTR.
Within Arabic captions, only the dynamic numeric or Latin fragment is isolated
LTR; the surrounding sentence remains RTL. Formatting reuses the shared money
and decimal presentation helpers and never changes stored values.

Lower-layer provider/repository errors remain language-neutral or map to stable
presentation states. The repository must not depend on UI locale.

## Responsive and visual behavior

The page uses the existing Tharwati theme, semantic Light/Dark tokens,
typography, spacing, cards, and minimum touch targets. It preserves `SafeArea`
and bottom-navigation spacing.

Phone layouts stack summary, allocation, and account groups vertically. Wider
layouts may place summary/allocation side by side when constraints allow, but
must not require tablet-specific behavior for correctness. Long account names,
symbols, currencies, and unbroken LTR financial strings must wrap or flex
without overflow. Loading and unavailable states should retain the same page
geometry where practical.

## Explicitly excluded and deferred

The Mobile Portfolio MVP does not include:

- portfolio health scoring;
- attention summaries or recommended actions;
- diversification dimension or risk/concentration drill-down;
- custody analysis;
- Buy, Sell, Dividend, Reinvest, Correct, or Reverse actions;
- trading previews, pickers, or confirmations;
- Gold/Silver or other non-Brokerage wealth;
- historical performance charts or return series;
- forecasting, advice, or automated rebalancing.

Portfolio Activity is removed from the target product rather than deferred.
Trade, dividend, and other transaction history remains in Brokerage Accounts
and holding details.

## Acceptance criteria

- Portfolio contains only eligible Brokerage securities and defaults to all
  eligible Brokerage accounts.
- Portfolio Analysis is a child of Wealth Analysis, not a mobile top-level tab.
- Dashboard Portfolio Allocation opens Portfolio Analysis directly.
- Scope changes consistently update summary, coverage, allocation, and holdings.
- Market value, cost basis, unrealized gain/loss, return, and coverage follow the
  rules above using decimal strings.
- Missing price/FX/value inputs never become zero and cannot create misleading
  totals or performance.
- Stale, Partial, Unavailable, Empty, Error, and Retry states are explicit.
- Holdings are grouped by Brokerage account and navigate to existing account and
  holding details.
- There are no trading or dividend controls in Portfolio.
- There is no Portfolio Activity surface; transaction history remains in
  Brokerage Accounts.
- Gold/Silver never appear in Portfolio.
- English/Arabic, RTL/LTR isolation, Light/Dark, SafeArea, and responsive layout
  match the shared mobile architecture.
- No new backend contract is required unless separately approved.

## Implemented architecture decisions

- Mobile loads holdings, projected balances, prices, and current FX through the
  existing authenticated contracts.
- Each Mobile total and the allocation use only their required inputs. Holding
  rows retain their available values.
- Shared Brokerage models and securities-allocation primitives prevent duplicate
  asset grouping and decimal rules.
- Every active Brokerage account remains selectable, including cash-only accounts.
- Portfolio owns refresh, preserves its last good result after refresh failure,
  and ignores superseded scope requests.
