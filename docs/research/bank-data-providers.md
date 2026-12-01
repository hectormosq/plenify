# Which bank-data provider fits Real and Demo users

Research for [#93](https://github.com/hectormosq/plenify/issues/93), child of the v2 roadmap map [#91](https://github.com/hectormosq/plenify/issues/91).
Researched 2026-12-01 against provider docs, terms and pricing pages. Where a fact could not be checked against a primary source, it is marked **unverified**.

## Context

- **Real user:** the owner, an individual in the EU, with private connections to their own banks.
- **Demo users:** invited friends who see sample data, so the app can be demoed without real accounts.
- **Later:** other people may connect their own banks. A public launch is out of scope, but it must not be blocked.
- The `bank-sync-mvp` branch already has a provider adapter (`server/src/banking/providers/BankProvider.ts`) with an Enable Banking adapter and an in-app `MockProvider`.

## Short answer

1. **Real user: keep Enable Banking in free restricted production mode.** It is the only provider found that is free, self-serve and allowed for a private individual using real EU bank accounts. It is limited to accounts linked to the app in the Control Panel and to personal, non-commercial use.
2. **Demo users: don't use a provider sandbox. Serve them Plenify's own mock adapter with synthetic data.** Provider sandboxes need a separate sandbox app and credentials, and they still go through a fake bank-login flow. A Demo user only needs to see sample data, and the existing `MockProvider` already does that with no third party and no cost.
3. **Later, other people's banks: this needs a contract, whatever the provider.** No provider found offers free real-bank access to third parties. The options are (a) a paid contract with a provider that acts as the licensed AISP for you (Enable Banking, Tink Standard, Salt Edge Partner Program), (b) your own AISP registration with your national authority, or (c) "bring your own credentials", where each person registers their own free Enable Banking restricted app, as self-hosted tools like Actual Budget and Firefly III do. Keeping the adapter layer means none of these is blocked.

## Comparison

| | Enable Banking | GoCardless Bank Account Data | Plaid | Tink | Salt Edge |
|---|---|---|---|---|---|
| Coverage of the owner's banks | Confirmed in the PoC | Unverified | Unverified | Unverified | **Unverified** today |
| Test data | Sandbox "Mock ASPSP", all countries, custom accounts, transactions and balances set in the Control Panel; sample data import | Sandbox institution (not checked) | Sandbox test institutions, `user_good`/`pass_good`, custom test data | Demo Bank, with per-country test providers and per-scenario test users | "Fake providers", up to 10 fake connections while Pending |
| Free real-bank mode | Restricted production: only linked accounts, personal or evaluation use, free | Closed to new accounts since July 2025 | Trial plan (10 Items) is US/Canada only | None found; production needs Tink verification | Test status: up to 100 live connections, 90 days, company onboarding |
| Third parties later | Contract, volume-based pricing with a minimum monthly invoice; Enable Banking is the licensed AISP | Not available to new customers | EU/UK production needs a separate compliance process, aimed at businesses | Standard plan uses Tink's licence; price "contact us" | Partner Program uses Salt Edge's licence; company sign-up, price on request |

## Provider details

### Enable Banking

- **Restricted mode.** A production app is activated by linking your own accounts in the Control Panel. "Using restricted applications you can only fetch data from accounts linked to the application." It stays restricted "until an agreement has been signed." ([Linked accounts](https://enablebanking.com/docs/api/linked-accounts/))
- Other users can still authorise with any bank, but unlinked accounts come back as an empty list. ([FAQ](https://enablebanking.com/docs/faq))
- **Terms.** Production use is limited to Linked Accounts and "available solely for evaluation purposes or for the personal use of private individuals." "The number of Linked Accounts per Application may be limited" (no number given). Use under these terms "is free of charge." The terms "do not grant any right or license to use the API for any business or professional purpose." ([Terms](https://enablebanking.com/terms))
- **Licensing.** "The API relies on Enable Banking acting as an authorised AISP." Customers do not need their own licence for the standard contract. Licensed TPPs can instead use their own eIDAS certificates, with Enable Banking as a technical provider. ([Terms](https://enablebanking.com/terms), [FAQ](https://enablebanking.com/docs/faq))
- **Pricing.** "Our pricing is volume based. The cost depends on the number of accounts accessed and payments made per month," with a minimum monthly invoice. Full production needs a contract and KYB. ([FAQ](https://enablebanking.com/docs/faq)) In December 2025 Enable Banking said "Personal usage, Sandbox and evaluation usage continue to be free of charge." ([Changelog Dec 2025](https://enablebanking.com/blog/2026/01/15/enable-banking-changelog-december-2025))
- **Sandbox.** Sandbox and production apps are separate and can't be moved between environments. Sandbox apps are activated automatically. ([API reference](https://enablebanking.com/docs/api/reference/)) The Mock ASPSP works for "All countries." You set data in the Control Panel or import a JSON export. It has a simulated login with no credentials. Payment initiation is not supported, and transactions come back in pages of 10. ([Sandbox](https://enablebanking.com/docs/api/sandbox))
- **Inside the project:** the owner's restricted app is active and the private connections work.

### GoCardless Bank Account Data (formerly Nordigen)

- The service is an authorised AISP (GoCardless SAS in the EEA). It covers all PSD2 EEA countries. Banks may limit access to 4 API calls per day per account. ([Overview](https://docs.gocardless.com/bank-account-data/overview))
- **Closed to new accounts.** "From July 2025 onwards, GoCardless has stopped accepting new Bank Account Data accounts." ([Actual Budget docs](https://actualbudget.org/docs/advanced/bank-sync/gocardless), secondary source) No official GoCardless notice was found. The GoCardless marketing pages no longer describe a free tier. **Not an option.**

### Plaid

- Plaid lists supported European countries, but products are listed only for Europe as a whole. ([Plaid support: products per country](https://support.plaid.com/hc/en-us/articles/27895826947735)) The institution explorer showed only GB, so coverage of the owner's banks is **unverified**. ([Europe coverage](https://plaid.com/docs/institutions/europe/))
- **Sandbox:** test institutions, `user_good` / `pass_good`, and custom test data. ([Sandbox](https://plaid.com/docs/sandbox/))
- **Free real data:** "Free Trial plans (US and Canada only)". Limited Production was replaced for teams created on or after 2026-04-15. ([Sandbox](https://plaid.com/docs/sandbox/)) For the EU and UK, a separate compliance process is required for Production. (Plaid support article [Sandbox, Production, Trial and Limited Production](https://support.plaid.com/hc/en-us/articles/16110110883479), read via search excerpt only.)
- **Verdict:** no free path for an EU individual, and coverage of the owner's banks is unconfirmed. **Not a fit now.**

### Tink (Visa)

- **Demo Bank:** simulated banks with no real credentials, with per-country providers for embedded, redirect and password flows. Each test user is a test case. ([Demo Bank](https://docs.tink.com/resources/console/demo-bank.md))
- **Production:** "Contact us to get verified for production access." ([Scale](https://tink.com/scale)) The Standard plan uses Tink's TPP licence, and the price is "Contact us." Enterprise can use your own licence. ([Pricing](https://tink.com/pricing/))
- **Verdict:** good demo banks, but no free real-bank mode for an individual. A possible paid route later.

### Salt Edge

- **Statuses.** Pending allows fake providers and "up to 10 fake Connections." Test allows live providers, "limited to 100 Connections," for 90 days. Live has no restrictions but needs a legal and technical compliance review. ([Docs v6](https://docs.saltedge.com/v6/))
- **Licensing.** The Partner Program lets businesses without a PSD2 licence use Salt Edge's licence. The sign-up form asks for a business email and company name, and pricing is by demo request. ([Partner Program](https://www.saltedge.com/products/account_information/partner_program))
- **Coverage:** the live country page rendered no list, so coverage of the owner's banks is **unverified**.
- **Verdict:** the 100-connection Test status could cover the owner and a few friends for 90 days, but it needs company onboarding. A possible paid route later.

## Demo users: recommended approach

- Demo mode should be an app feature, not a provider feature. Pick the adapter per user: the Real user gets `enablebanking`, and Demo users get the mock adapter with seeded, synthetic data. Never use the owner's real data.
- This is free, has no third party and no extra keys, and works offline and in CI.
- A provider sandbox (Enable Banking Mock ASPSP, Tink Demo Bank) is still useful for **testing the adapter itself** against a realistic API. It isn't needed to show sample data to Demo users.

## Letting other people connect their own banks later

- Under PSD2, accessing someone else's account data is an account information service. It needs AISP authorisation (registration with a national authority) or working under a licensed provider's licence. All four active providers offer the second route, but only under a business contract.
- **Cheapest route that isn't blocked:** "bring your own Enable Banking app". Each person registers a free restricted app and links their own accounts. This matches Enable Banking's "personal use of private individuals" terms, but it is only realistic for technical friends. Each person needs their own key and app ID, so Plenify would have to store per-user credentials.
- Linking a friend's accounts into the **owner's** restricted app is technically possible (they go through the bank login), but it is outside "personal use" and could be shut down. **Not recommended.**
- For a real public launch, compare quotes from Enable Banking (volume-based plus minimum invoice), Tink Standard and the Salt Edge Partner Program. None of them publishes a price.

## What could not be verified

- The live Enable Banking ASPSP list (`enablebanking.com/open-banking-apis`) loads behind an authenticated API.
- Current coverage of the owner's banks on Plaid, Tink, Salt Edge and GoCardless.
- The exact cap on linked accounts per restricted Enable Banking app ("may be limited", no number).
- Any published prices for Enable Banking, Tink, Salt Edge, or Plaid EU.
- An official GoCardless notice of the signup closure (only secondary sources).
