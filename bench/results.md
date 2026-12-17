### Grouping

| Runs | Bugs | Failing tests | Groups (raw message) | Groups (exception type) | Groups (test-report-mcp) | Groups mixing two bugs: type / ours |
|---|---:|---:|---:|---:|---:|---:|
| Python, one bug (10) | 10 | 126 | 125 | 10 | 30 | 0 / 0 |
| Python, two bugs (5) | 10 | 124 | 123 | 8 | 27 | 2 / 2 |
| Java, one bug (8) | 8 | 180 | 99 | 9 | 26 | 0 / 0 |
| Java, two bugs (4) | 8 | 164 | 87 | 7 | 24 | 1 / 1 |

### Localization and size

| Runs | Crash bugs: buggy file in top 3 | Exact line in top 3 | Within 3 lines | Wrong-value bugs: buggy file in top 3 | JUnit XML / tool output |
|---|---:|---:|---:|---:|---:|
| Python, one bug | 3/3 | 1/3 | 2/3 | 0/7 | 26x smaller |
| Python, two bugs | 3/3 | 1/3 | 2/3 | 0/7 | 19x smaller |
| Java, one bug | 3/3 | 2/3 | 2/3 | 0/5 | 85x smaller |
| Java, two bugs | 3/3 | 2/3 | 2/3 | 0/5 | 78x smaller |

### Per run

| Run | Kinds | Failing | Groups | Mixed | Exact line | Within 3 | File | XML chars | Tool chars |
|---|---|---:|---:|---:|---|---|---|---:|---:|
| py-round-down | value | 62 | 7 | 0 | no | no | no | 56781 | 3200 |
| py-tier-boundary | value | 16 | 5 | 0 | no | no | no | 26388 | 1486 |
| py-tax-exemption | value | 19 | 5 | 0 | no | no | no | 31942 | 1661 |
| py-ship-floor | value | 7 | 3 | 0 | no | no | no | 22760 | 803 |
| py-format-pad | value | 7 | 2 | 0 | no | no | no | 21910 | 574 |
| py-coupon-rate | value | 7 | 3 | 0 | no | no | no | 22379 | 807 |
| py-tax-on-gross | value | 4 | 2 | 0 | no | no | no | 19803 | 538 |
| py-sku-case | crash | 1 | 1 | 0 | no | yes | yes | 17327 | 195 |
| py-thousands | crash | 2 | 1 | 0 | yes | yes | yes | 18506 | 227 |
| py-regex-case | crash | 1 | 1 | 0 | no | no | yes | 17452 | 187 |
| py-round-down+py-sku-case | value, crash | 63 | 8 | 0 | no, no | no, yes | no, yes | 57541 | 3368 |
| py-tier-boundary+py-ship-floor | value, value | 21 | 6 | 1 | no, no | no, no | no, no | 30482 | 1902 |
| py-tax-exemption+py-thousands | value, crash | 21 | 6 | 0 | no, yes | no, yes | no, yes | 33881 | 1861 |
| py-format-pad+py-regex-case | value, crash | 8 | 3 | 0 | no, no | no, no | no, yes | 22795 | 734 |
| py-coupon-rate+py-tax-on-gross | value, value | 11 | 4 | 1 | no, no | no, no | no, no | 25616 | 1161 |
| java-round-down | value | 41 | 6 | 0 | no | no | no | 201781 | 2973 |
| java-tier-boundary | value | 15 | 4 | 0 | no | no | no | 88434 | 1463 |
| java-tax-exemption | value | 16 | 4 | 0 | no | no | no | 100365 | 1621 |
| java-ship-floor | value | 6 | 2 | 0 | no | no | no | 49957 | 697 |
| java-coupon-rate | value | 5 | 2 | 0 | no | no | no | 46959 | 631 |
| java-catalog-key | crash | 22 | 1 | 0 | no | no | yes | 120452 | 769 |
| java-thousands | crash | 1 | 1 | 0 | yes | yes | yes | 26837 | 277 |
| java-exact-scale | crash | 74 | 6 | 0 | yes | yes | yes | 344401 | 3039 |
| java-round-down+java-catalog-key | value, crash | 53 | 7 | 0 | no, no | no, no | no, yes | 252479 | 3402 |
| java-tier-boundary+java-ship-floor | value, value | 20 | 5 | 1 | no, no | no, no | no, no | 110402 | 1918 |
| java-tax-exemption+java-thousands | value, crash | 17 | 5 | 0 | no, yes | no, yes | no, yes | 104449 | 1871 |
| java-coupon-rate+java-exact-scale | value, crash | 74 | 7 | 0 | no, yes | no, yes | no, yes | 346472 | 3301 |
