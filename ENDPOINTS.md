# Endpoints

Every address the app answers, kept in step with the code: a change to an address or a query
key updates this file in the same change. The site is static: each page is
`src/pages/<path>.astro`, built to `dist/<path>.html` and served at `/<path>` (`index.astro` at
`/`), never with a trailing slash. No address redirects (PRD RD-29): an address with no page is a
404. The pages read their state from the query string only; no page reads or writes a fragment
(`#...`).

Unknown query keys are ignored, and a value the page does not know reads as the default.
A sort's direction (`dir`) defaults to that sort's own, so it is written only when it
runs the other way.
Keys marked _repeated_ may appear more than once (`?f.cards=a&f.cards=b`). Pages that rewrite their
own address leave a key out while it holds its default, so the bare path is the default view.

Tabs are paths, the open record is in the query (`card`, `limit`, `list`; _Owed_'s `day`,
_Trends_' `period`, Settings' `panel`),
filters are prefixed `f.` and search is `q` (PRD RD-22 to RD-29).

## Home

Two tabs, each its own page (RD-22): _Needs you_ at `/` and _Owed_ at `/owed`, under the page
title on every width. `/owed` is a top-level path, as Home's own is `/`; the tab bar lights Home
for both. Each tab shows everything (no _See more_). A card opens in its panel over the tab on
show (`card`), as on `/cards`. The cards that can take a purchase now are `/cards?f.status=ready`;
the old `/ready` tab is gone, with no redirect (RD-29), so its address is a 404.

### `/`

_Needs you_: overdue bills, late and soon planned payments, lists waiting for the spender,
drafts, annual fees and cards not updated for 90 days, money at risk first (DD-62, DD-259).

| Key    | Values  | Default | Notes                                                                                                                                                                                                   |
| ------ | ------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `card` | card id | none    | Opens the card's panel (an overdue bill's _Open card_ or _Pay_, an annual fee's row, a stale card's _Edit card_). Wins over `list`. An invalid id or a card not stored opens nothing, and the key goes. |
| `list` | list id | none    | Opens the list's panel (a waiting list's or a draft's row), as on `/transactions/lists`. A list not stored opens nothing, and the key goes.                                                             |

A list's row and _Open card_ push their key (Back closes the panel); another row rewrites it.
_Pay_ on an overdue bill opens the card's panel straight on its pay form with the amount left
filled in; the form has no address (`/?card=<id>`), and its save, _Cancel_ and ‹ swap the card
back in place. _Edit card_ on a card not updated for a while opens its panel straight on its form
the same way (`/?card=<id>`).

### `/owed`

_Owed_: the money to have ready each day (DD-211): a calendar, or the days by week or by month,
under the totals. Cards' search and _Filter_, with no sort and no group. A day, or the late
money, opens in the detail panel, as a list does on `/transactions/lists`.

| Key           | Values                             | Default        | Notes                                                                                                                                                                                                                         |
| ------------- | ---------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`           | text                               | empty          | Search: the card's id, name, last 4 or comment, as on `/cards`.                                                                                                                                                               |
| `f.locations` | stored location id, _repeated_     | any            | Only cards kept there. An id with no stored location is dropped.                                                                                                                                                              |
| `f.owners`    | stored owner id, _repeated_        | any            | Only cards held by them (a supplementary card's own holder, else its limit group's owner).                                                                                                                                    |
| `f.range`     | `7`, `14`, `30`, `60`, `all`       | `30`           | How far ahead from today; `all` is everything owed. Late money counts whatever the range.                                                                                                                                     |
| `f.shows`     | `bill`, `plan`, `open`, _repeated_ | `bill`, `plan` | Which money: closed bills, planned payments, open statements (estimates). Open statements are hidden by default (DD-216). Written only when not bills and plans; then every kind shown is written. None reads as the default. |
| `view`        | `calendar`, `week`, `month`        | `calendar`     | The calendar, or the days in week or month sections.                                                                                                                                                                          |
| `month`       | `YYYY-MM`                          | see notes      | The calendar's month; without it, the open day's month, else the next paying day's. A month with nothing in range reads as today's.                                                                                           |
| `day`         | `YYYY-MM-DD`, `late`               | none           | Opens the day's panel (its cards, each with _Pay_), or the late money's. An invalid value opens nothing, and the key goes.                                                                                                    |
| `card`        | card id                            | none           | Opens the card's panel (_Pay_ in a day's panel). Wins over `day`. An invalid id or a card not stored opens nothing, and the key goes.                                                                                         |

A search, filter or view change rewrites the address (`replaceState`), keys at their default left
out, keeping the open `day` or `card`; ‹ or › writes `month`. A calendar day, a list row, _Late_
in the totals or today's red cell opens the panel the way a list's row does on the Lists tab:
pushing `day` from nothing, rewriting it when a panel is open; × steps back over it. _Pay_ in the
panel pushes `?card=<id>` in place of `day` on the card's pay form with the amount filled in, so
Back returns to the day. No day is open at first. Example:
`/owed?f.owners=KC&f.range=14&view=week&day=2026-11-18`. What each card owes is `/cards`'
`f.states` filter (DD-210).

## Transactions

Three tabs, each its own page (RD-22): _Ledger_ at `/transactions`, _Lists_ at
`/transactions/lists` and, while its experiment switch is on (DD-231), _Trends_ at `/transactions/trends`,
under the page title on every width. The tab bar lights Transactions for all of them, and for the
list pages under `/transactions/lists/`. A filter takes `f.` (RD-29).

### `/transactions`

The ledger: the month's summary, _Upcoming_, and purchases and payments by day.

| Key       | Values                                          | Default        | Notes                                                                                                                                                            |
| --------- | ----------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`       | any text                                        | empty          | Search: a card, a note or an amount.                                                                                                                             |
| `f.types` | `purchase`, `payment` (repeated)                | any            | Entry types.                                                                                                                                                     |
| `f.cards` | card id (repeated)                              | any            | Cards.                                                                                                                                                           |
| `f.range` | `today`, `week`, `month`, `lastMonth`, `custom` | none           | Date preset.                                                                                                                                                     |
| `f.from`  | `YYYY-MM-DD`                                    | none           | Range start; an invalid date is dropped.                                                                                                                         |
| `f.to`    | `YYYY-MM-DD`                                    | none           | Range end; an invalid date is dropped.                                                                                                                           |
| `sort`    | `date`, `amount`                                | `date`         | Order.                                                                                                                                                           |
| `dir`     | `asc`, `desc`                                   | the sort's own | Direction: `date` and `amount` default to `desc` (newest, biggest first).                                                                                        |
| `by`      | `day`, `card`, `none`                           | `day`          | Sections: each day (in the date sort's direction, else newest first), each card by id, or one flat list.                                                         |
| `card`    | card id                                         | none           | Opens the card's panel (a purchase's _Open card_), as on `/cards`. An id not in the card id format (RD-28) or a card not stored opens nothing, and the key goes. |

Search, filter, sort and group changes rewrite the address (`replaceState`), keeping `card`. A row opens
in place; a purchase's _Open card_ opens the card's panel, pushing `card` (Back closes it), and
its _Open list_ links to `/transactions/lists?list=<id>`. Example:
`/transactions?f.types=purchase&f.cards=12.3&sort=amount&card=12.3`.

### `/transactions/lists`

Every purchase list, in sections (DD-188).

| Key          | Values                                          | Default  | Notes                                                                                                                                              |
| ------------ | ----------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`          | any text                                        | empty    | Search: a line's card id, name, last 4 or note.                                                                                                    |
| `f.statuses` | `draft`, `sent`, `saved` (repeated)             | any      | Status.                                                                                                                                            |
| `f.cards`    | card id (repeated)                              | any      | A list with any of them on a line.                                                                                                                 |
| `f.range`    | `today`, `week`, `month`, `lastMonth`, `custom` | none     | Date preset, on the list's date.                                                                                                                   |
| `f.from`     | `YYYY-MM-DD`                                    | none     | Range start, on the list's date; an invalid date is dropped.                                                                                       |
| `f.to`       | `YYYY-MM-DD`                                    | none     | Range end, on the list's date; an invalid date is dropped.                                                                                         |
| `by`         | `status`, `month`, `none`                       | `status` | Sections: drafts, waiting and saved by date; each month, newest first; or every list in one.                                                       |
| `list`       | list id, or `new`                               | none     | Opens the list's panel; `new` opens a new list's builder there (DD-246). An empty id or a list not stored opens nothing, and the key is taken out. |
| `cards`      | card id (repeated)                              | none     | With `list=new`: the cards on the new list, in order, each once; cards that cannot take purchases are dropped.                                     |
| `card`       | card id                                         | none     | Opens the card's panel (a list's line), as on `/cards`; wins over `list`.                                                                          |

Search, filter and grouping changes rewrite the address (`replaceState`), keeping the open record.
A row opens its list's panel the way a tile does on `/cards` (push from nothing, rewrite when one
is open). A line in the list panel opens its card's panel a step deeper (pushes `?card=<id>` in
place of `list`, so Back returns to the list). Writing, editing and answering a list happen in its
panel (DD-246): the panel's _Edit_ (a draft) opens the builder and _Record reply_ (a waiting list)
the reply, each a form over the list's summary that pushes an entry with the address unchanged, so
Back and ‹ return to the summary; _Confirm_ and the ⋯ menu's _Merge_ write in place; the ⋯ menu's
_Duplicate_ (a new draft) and _Move back to draft_ open that draft straight on its edit form; its
_Delete draft_ and _Cancel list_ close the panel (DD-220). A save shows the list saved (or the one it
merged into) in the panel, the form's entry stepped back over.

_+ Add list_ (at the end of the search row) opens a new list's builder in place: `list=new`, pushed
from nothing or rewritten over an open panel, with any old `cards` taken out. A card's _Use on a
list_ leads to `/transactions/lists?list=new&cards=<id>`. Adding or removing a card rewrites `cards`
in place, never pushing, so a reload keeps them (nothing is stored until _Save as draft_). Saving
writes the new list's `?list=<id>` over the builder's entry, `cards` gone, so Back does not reopen
the builder. The add-a-card sheet (and the reply's card sheet) is not in the address: opening it
pushes an entry with the address unchanged, so Back closes it and the form stays as typed; picking
a card, _All cards_ and the card before or after change nothing in history; _Add to list_,
_Remove from list_, _Done_ and Close step back over its entry.

- `/transactions/lists?list=new` -- an empty new list.
- `/transactions/lists?list=new&cards=12.3&cards=7` -- a new list holding those cards.
- `/transactions/lists?f.statuses=draft&by=month&list=<id>` -- drafts by month, one open in its panel.

### `/transactions/trends`

_Trends_ (DD-232), an experiment (DD-231): a dashboard of purchases, payments and what the cards
owed, month by month: the key figures on top, then tabs of grouped panels. Cards' search and
_Filter_, with no sort and no group, and the range as buttons beside them. A month opens in the detail
panel, as a day does on `/owed`. While its switch (`trends`) is off, the tab is hidden and the page
says so, linking to `/settings`.

| Key           | Values                                      | Default    | Notes                                                                                                                                                        |
| ------------- | ------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `q`           | text                                        | empty      | Search: the card's id, name, last 4 or comment, as on `/cards`.                                                                                              |
| `f.locations` | stored location id, _repeated_              | any        | Only cards kept there. An id with no stored location is dropped.                                                                                             |
| `f.owners`    | stored owner id, _repeated_                 | any        | Only cards held by them, as on `/owed`.                                                                                                                      |
| `f.range`     | `3`, `6`, `12`, `all`                       | `12`       | How many months, this one last; `all` runs from the first month with a purchase or a paid payment.                                                           |
| `tab`         | `overview`, `spending`, `payments`, `cards` | `overview` | Which tab of panels shows. Anything else reads as the overview.                                                                                              |
| `period`      | `YYYY-MM`                                   | none       | Opens the month's panel (its cards, _Open in Ledger_). An invalid value opens nothing, and the key goes.                                                     |
| `card`        | card id                                     | none       | Opens the card's panel (a card in a month's panel, _Owed by card_ or the cards table). Wins over `period`. An invalid id or a card not stored opens nothing. |

The earlier `f.shows` (purchases, payments) is no longer written, and is ignored when read: the
dashboard always shows both. A search, filter, range or tab change rewrites the address
(`replaceState`), keys at their default left out, keeping the open `period` or `card`. A month in a
month chart opens the panel the way a day does on `/owed`: pushing `period` from nothing, rewriting it
when a panel is open; pressing the open month again, or ×, closes it. A card in the panel pushes
`?card=<id>` in place of `period`, so Back returns to the month. _Open in Ledger_ goes to
`/transactions?f.range=custom&f.from=<start>&f.to=<end>`.
Example: `/transactions/trends?f.range=6&f.owners=KC&tab=spending&period=2026-11`.

## Cards

Two tabs, each its own page (RD-22): _Cards_ at `/cards` and _Limits_ at `/cards/limits`, under
the page title on every width. The tab bar lights Cards for both. A filter takes `f.` (RD-29).

### `/cards`

| Key           | Values                                                         | Default        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `q`           | any text                                                       | empty          | Search: a card's id, name, last 4 or comment.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `f.locations` | location id (repeated)                                         | any            | Kept only when the id is a stored location.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `f.owners`    | stored owner id (repeated)                                     | any            | Card owner.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `f.groups`    | stored limit group id (repeated)                               | any            | Limit group (DD-257). Kept only when the id is a stored group; a card in any picked group shows.                                                                                                                                                                                                                                                                                                                                                                                      |
| `f.status`    | `ready` (repeated)                                             | any            | `ready`: the card can take a purchase now (DR-12): unarchived and kept at a place that takes purchases. Archived cards then leave the _Archived_ list too.                                                                                                                                                                                                                                                                                                                            |
| `f.usage`     | `current`, `idle`, `used`, `unused` (repeated)                 | any            | `current`: a purchase on the open statement; `idle`: none on it yet; `used`: a purchase on any statement, ever, paid off or not; `unused`: never one. A card matching any picked one shows. `used` and `unused` mean what they did before `current` and `idle` came.                                                                                                                                                                                                                  |
| `f.states`    | `owes`, `open`, `overdue`, `soon`, `credit` (repeated)         | any            | `owes`: owes now; `open`: the open statement still has money left; `overdue` and `soon`: the oldest unpaid bill is past due or due within 7 days (as on `/owed`); `credit`: holds credit. A card matching any picked one shows.                                                                                                                                                                                                                                                       |
| `f.fee`       | `met`, `pending`, `fixed`, `none` (repeated)                   | any            | The card's annual fee this fee year (DR-32): `met` waived, `pending` waivable and not met yet, `fixed` can't be waived, `none` no fee. A card matching any picked one shows.                                                                                                                                                                                                                                                                                                          |
| `sort`        | `card`, `room`, `name`, `close`, `due`, `used`, `fee`, `last4` | `card`         | Order within each section. `card` is by card id. `close` puts the soonest upcoming close date first; `due` the soonest due date shown on the card (the oldest closed statement still owing money, until it is paid off, then the open period's, DD-217). `used` is what the card itself owes now, less its credit (not its limit group's total). `fee` puts the soonest fee bill month first; cards with no fee come last either way. `last4` puts the lowest last four digits first. |
| `dir`         | `asc`, `desc`                                                  | the sort's own | Direction. `room` and `used` default to `desc` (most room, most used first), the others to `asc`.                                                                                                                                                                                                                                                                                                                                                                                     |
| `by`          | `place`, `holder`, `limit`, `none`                             | `place`        | Sections: each place, each account holder, each limit group (A to Z), or one flat list.                                                                                                                                                                                                                                                                                                                                                                                               |
| `card`        | card id                                                        | none           | Opens the card's detail panel (RD-23). An empty id, an id not in the card id format (RD-28) or a card not stored opens nothing, and the key is taken out of the address.                                                                                                                                                                                                                                                                                                              |

Search, filter and sort changes rewrite the address (`replaceState`), keeping `card`. Example:
`/cards?f.owners=KC&f.usage=used&sort=used&card=12.3`; the cards to spend on, most room first:
`/cards?f.status=ready&sort=room`; the fees still to waive, soonest first: `/cards?f.fee=pending&sort=fee`; two limit groups' cards:
`/cards?f.groups=g1&f.groups=g2`.

The card panel (DD-196): a tile's click opens it, pushing `card` when no panel is open and
rewriting the entry when one is, so Back closes it rather than walking through every card seen.
Every address the page rewrites keeps `card`. No form in the panel is in the address: _Edit_,
_Add purchase_, a purchase's _Edit_ and _Make a payment_ push an entry with the address unchanged
(Back returns to the card, and a reload shows the card); _+ Add card_ (at the end of the search
row) opens a blank card form with the address unchanged (pushed when no panel is open, else over
the open card's entry without `card`), and adding the card writes `card=<new id>` over that
entry. Closing (×, Escape, the backdrop) steps back over every entry the panel pushed, or, on an
address opened with `card` already in it, rewrites it without `card`. A tile links to
`/cards?card=<id>`, which a new tab opens. Example: `/cards?q=kbank&card=12.3`.

### `/cards/limits`

Every limit group, one compact tile each, in sections (DD-197, DD-255).

| Key        | Values                                                | Default                                  | Notes                                                                                                                    |
| ---------- | ----------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `q`        | any text                                              | empty                                    | Search: a group's name, or the name of one of its cards.                                                                 |
| `f.owners` | stored owner id (repeated)                            | any                                      | The group's account holder.                                                                                              |
| `f.used`   | `0-20`, `20-50`, `50-80`, `80-100`, `over` (repeated) | any                                      | The share of the limit used, in bands; `over` is room below zero (DD-256).                                               |
| `sort`     | `name`, `room`, `used`                                | `name`                                   | A to Z by name; by room left; by the share of the limit used. Ties A to Z.                                               |
| `dir`      | `asc`, `desc`                                         | `desc` for `room` and `used`, else `asc` | Direction.                                                                                                               |
| `by`       | `holder`, `status`, `none`                            | `holder`                                 | Sections: by account holder; by over limit, getting full and room to spend; or one list.                                 |
| `limit`    | limit group id                                        | none                                     | Opens the group's limit panel. An empty id or a group not stored opens nothing, and the key is taken out of the address. |
| `card`     | card id                                               | none                                     | Opens the card's panel (a group's card), as on `/cards`; wins over `limit`.                                              |

Search, filter and sort changes rewrite the address (`replaceState`), keeping the open record.
A group's tile opens its panel the way a card's tile does on `/cards` (push from nothing, rewrite
when one is open). A card in the limit panel opens the card's panel a step deeper: it pushes
`?card=<id>` (in place of `limit`), so Back returns to the group. _Edit_ in the limit panel puts
the group form there, pushing an entry with the address unchanged; _+ Add limit_ (at the end of
the search row) opens a blank group form with the address unchanged, and adding the group writes
`limit=<new id>` over its entry. Deleting a group (from its form, when no card uses it) closes
the panel. Example: `/cards/limits?f.owners=KC&sort=room&by=status&limit=<id>`.

## Settings

### `/settings`

| Key     | Values                                                       | Default | Notes                                                                         |
| ------- | ------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------- |
| `panel` | `locations`, `owners`, `data`, `export`, `restore`, `delete` | none    | The panel open beside Settings (RD-17, RD-30, RD-31, DD-203, DD-204, DD-253). |

_Manage locations_, _Manage owners_, _Data summary_, _Export a copy…_, _Restore a copy…_ and _Delete data…_
each open their panel the way a card's tile opens its panel on `/cards`: push from nothing, rewrite
when another is open; × steps back over it, and Back closes it. `locations` adds, renames and
deletes the stored locations (only one no card is kept at) and ticks _Takes purchases_; `owners`
adds, renames and deletes the stored owners (only one no limit group or supplementary card names);
`data` sums up what this browser holds, kind by kind, and the space it takes (read only);
`export`, `restore` and `delete` pick kinds and a period and download or copy a copy, restore one
(Merge or Replace) or delete records, and stay open, saying what they did. A restore's or delete's choices are not in the
address: reopening one starts fresh. Any other value opens nothing and the key is
rewritten away. Every note that says where to tick a place links to `/settings?panel=locations`.
