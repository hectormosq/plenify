# Pages and navigation

Every page of the client, how the user reaches it and where it leads. Terms follow [`client/GLOSSARY.md`](../client/GLOSSARY.md). Update this map whenever a page, menu entry, link or redirect changes.

## Pages

| URL | Page | In the menu | Sign-in | Account setup gate |
|---|---|---|---|---|
| `/` | Entry point; redirects to `/dashboard` (`client/next.config.ts`) | no | no | no |
| `/dashboard` | Main: month selector, Expense / Income pie tabs, Add, the latest Transactions | Main | no | shows an alert linking to Set up your Accounts |
| `/transaction-list` | Transaction list: month selector, description search, Transactions needing attention | List | no | no |
| `/transaction/[id]` | Transaction: read-only details, Source records with Detach, and stored record | no | no | no |
| `/overview` | Year grid of totals by Category and month | Overview | no | no |
| `/admin/add` | Add a Transaction | Add | no | yes |
| `/admin/add/[id]` | Edit or delete a Transaction | no | no | yes |
| `/admin/categories` | Categories, with Reset Categories | Categories | no | no |
| `/admin/accounts` | Accounts: rename, kind, merge, Transactions not in an Account yet | Accounts | no | links to Set up your Accounts |
| `/admin/upload` | Upload a file into an Account: upload, set up the parser, review | Upload | no | yes |
| `/accounts/setup?next=` | Set up your Accounts: put Transactions without an Account into one | no | no | it is the gate's target |
| `/profile` | Profile, Drive Backup, Bank connections card, Delete my data | user menu; signed out, the Settings menu (the menu drawer on mobile) | Drive Backup only | no |
| `/bank/connections` | Bank connections: connect, renew, remove, choose accounts; every Source, bank and file, with its Coverage periods, Skipped rows and Imports | no | no | no |
| `/sources/skipped?source=` | Skipped: the Dismissed records of one Source, to restore them | no | no | no |
| `/bank/callback` | Where the bank returns after its login; finishes the Bank connection and the first Sync | no | no | no |

The `/bank/*` pages answer 404 unless `BANK_ENABLED=true`. The account setup gate (`client/app/hooks/useAccountSetupGate.ts`) sends the user to `/accounts/setup?next=<current page>` while any Transaction has no Account.

## Flow

Solid arrows are links and buttons; dashed arrows are redirects, gates and round trips outside the app.

```mermaid
flowchart TD
  ROOT["/ · Entry point"]
  GOOGLE(["Google sign-in"])
  BANK(["Bank login"])

  subgraph MENU["Header, on every page"]
    HDR["Header menu"]
  end

  subgraph MENUPAGES["Pages in the menu"]
    DASH["/dashboard · Main"]
    LIST["/transaction-list · Transaction list"]
    OVER["/overview · Overview"]
    ADD["/admin/add · Add"]
    CAT["/admin/categories · Categories"]
    ACC["/admin/accounts · Accounts"]
    UP["/admin/upload · Upload"]
    PROF["/profile · Profile"]
  end

  subgraph OTHER["Pages reached only by links or redirects"]
    DETAIL["/transaction/[id] · Transaction"]
    EDIT["/admin/add/[id] · Edit"]
    SETUP["/accounts/setup · Set up your Accounts"]
    CONN["/bank/connections · Bank connections"]
    CB["/bank/callback · Bank callback"]
    SKIP["/sources/skipped · Skipped"]
  end

  ROOT -.->|"redirect"| DASH

  HDR -->|"Main"| DASH
  HDR -->|"List"| LIST
  HDR -->|"Overview"| OVER
  HDR -->|"Add"| ADD
  HDR -->|"Categories"| CAT
  HDR -->|"Accounts"| ACC
  HDR -->|"Upload"| UP
  HDR -->|"Profile"| PROF
  HDR -->|"Sync indicator, once a Bank connection exists"| CONN
  HDR -.->|"Sign in"| GOOGLE
  GOOGLE -.->|"back to the same page"| HDR

  DASH -->|"Add"| ADD
  DASH -->|"See All"| LIST
  DASH -->|"description on a row"| DETAIL
  DASH -->|"Edit on a row"| EDIT
  DASH -->|"alert"| SETUP
  LIST -->|"description on a row"| DETAIL
  LIST -->|"Edit on a row"| EDIT
  OVER -->|"month cell, then a description"| DETAIL
  SETUP -->|"description in the preview"| DETAIL
  DETAIL -->|"Edit transaction"| EDIT
  DETAIL -->|"Match marks"| LIST
  DETAIL -->|"Detach, then the Transaction it went to"| DETAIL
  DETAIL -->|"no longer exists: Back to the list"| LIST
  ACC -->|"Set up your Accounts"| SETUP
  PROF -->|"Manage bank connections"| CONN
  PROF -->|"Delete my data, then Close: the page reloads"| PROF

  ADD -.->|"gate"| SETUP
  EDIT -.->|"gate"| SETUP
  UP -.->|"gate"| SETUP
  SETUP -.->|"Continue to next, by default Main"| DASH

  ADD -->|"Submit: stays, form resets"| ADD
  EDIT -->|"Delete"| OVER
  EDIT -->|"save failed: Back to the list"| LIST
  UP -->|"Finish, Leave and resume later, Discard"| OVER

  CONN -->|"connect, Renew, Connect again"| BANK
  CONN -->|"Skipped on a Source"| SKIP
  ACC -->|"Skipped"| SKIP
  BANK -.->|"redirect URL"| CB
  CB -.->|"first Sync done"| LIST
  CB -->|"Back to connections"| CONN
```

## Compared with the 2025 flow (#15, #20)

| 2025 proposal | Today |
|---|---|
| Dashboard, Transaction list, Transaction form | present; one form for add and edit |
| Transaction details page with an Edit button | present, read-only; rows of the list also keep their Edit link |
| A New transaction button on the list | missing: only the header and the dashboard have Add |
| Add on the dashboard opens with the selected kind | missing: the form always starts as Expense (#201) |
| List filters by time range, Category and amount | month and description search only (#218) |

Not reachable from the UI: a Guest entry ("Try with sample data", decided in #97). Signed out, the Sync indicator appears only once a Bank connection exists, so a first-time visitor reaches Bank connections only through Profile.
