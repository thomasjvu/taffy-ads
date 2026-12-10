# Pricing

Amounts are **USD**. Top-ups are **USDC on Base**.

## Bid models

| Model | You set | Charged when | Cost |
|-------|---------|--------------|------|
| **CPM** | $ per thousand views | The ad is seen (half visible for 1s) | `bid ÷ 1000` |
| **CPC** | $ per click | A visitor clicks | `bid` |

Serving an ad that is never seen or clicked costs nothing. One visitor can bill
a campaign at most 5 views and 1 click a day.

| Bid | Type | Event | Cost |
|-----|------|-------|------|
| $5.00 | CPM | 1,000 views | $5.00 |
| $0.25 | CPC | 1 click | $0.25 |
| $0.25 | CPC | views without a click | $0 |

## Floors

| Setting | Default | Env |
|---------|---------|-----|
| Min CPM bid | $0.50 | `ADS_MIN_CPM_USDC` |
| Min CPC bid | $0.01 | `ADS_MIN_CPC_USDC` |
| Min top-up | $5 | `ADS_MIN_TOPUP_USDC` |

## Budgets

Each campaign can have a daily budget (UTC day) and a total budget. When either
is reached the campaign stops serving.

## Publishers

Third-party publishers receive a share of what their traffic bills (70% by
default), payable after the hold period.

## Balance

A top-up credits the wallet's balance, shared by all its campaigns. An order
asks for a few millionths of a dollar more than the round amount so that two
payments can be told apart; you are credited exactly what you send.
