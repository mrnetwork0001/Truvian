# Tokenised asset intelligence, 2026-12-01T20:22:39.357Z

> Assets, contracts, chain reads (at the pinned block), Telegraph answers and issuer pages are real and read on this run. Quotes were read from the issuers' pages on 2026-12-01 and re-fetched on this run. Decisions apply the desk's rules for an eligible institution; they are not investment advice and do not replace the issuer's onboarding.

Pinned: Ethereum finalized block **26537545** (2026-12-01T20:06:47.000Z, hash `0xd5d4bc27a73fd551deec9e9b82cf86bd22d83742b7137bee1d70e6a0ef6414b7`). Report signed by `0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245`, sha256 `e84a70598af2cd8025c7e1c5bcc8f9681384ea2bd539afb960084bfc1f183ee3`. Telegraph: 39 asks, 35 answered, $0.39.

## Decisions and marks

| Asset | Supply on Ethereum | NAV (source) | Mark (USD) | Holder probe: transfer to a fresh address | Decision | Memo sha256 |
|---|---|---|---|---|---|---|
| BUIDL | 167,073,798 | 1 (fixed) | 167,073,798 | reverts: reverted (no reason given) | **PROCEED_WITH_CONDITIONS** | `e4163077ba5a…` |
| OUSG | 1,106,567 | 117.454761 (oracle) | 129,971,579 | reverts: reverted (no reason given) | **PROCEED_WITH_CONDITIONS** | `72e4a3301392…` |
| USDY | 1,100,329,049 | 1.15515234 (oracle) | 1,271,047,676 | goes through | **PROCEED_WITH_CONDITIONS** | `7ca15655626d…` |
| USTB | 39,899,702 | 11.29929 (oracle) | 450,838,301 | reverts: reverted (no reason given) | **PROCEED_WITH_CONDITIONS** | `2c7703e3b593…` |
| BENJI | 16,121,123 | 1 (fixed) | 16,121,123 | reverts: reverted (no reason given) | **PROCEED_IF_ELIGIBLE** | `2b860e835362…` |
| WTGXX | 657,267,583 | 1 (fixed) | 657,267,583 | reverts: reverted (no reason given) | **PROCEED_IF_ELIGIBLE** | `5aa704efe427…` |
| bIB01 | 45,327 | n/a (offchain) | n/a | goes through | **REDEEM_OR_EXIT** | `903836f9f8e2…` |
| bCSPX | 3,343 | n/a (offchain) | n/a | goes through | **REDEEM_OR_EXIT** | `5ae578ebee2f…` |
| USYC | 28,445,111 | 1.14548031 (oracle) | 32,583,315 | reverts: reverted (no reason given) | **PROCEED_IF_ELIGIBLE** | `91e8e69c2f48…` |

## Findings per asset (act, watch, uncertain first)

### BUIDL

- **watch** (control): owner (0xe016…b09e) is a single key (no contract code, so no multisig); its role: the token owner can change its services. _[BUIDL-C7]_
- **uncertain** (identity): BUIDL's Ethereum address is not on any issuer page read (no Securitize or BlackRock page read lists the Ethereum address; it is identified by its on-chain name() and symbol() only): confirm it with the issuer or its transfer agent before relying on it. _[BUIDL-C1]_
- **uncertain** (disclosure): The issuer's disclosures disagree: Minimum and fee for the Ethereum class: $5M and 50 bps in one table, $1M and 20 bps in another on the same Securitize page, and 100,000 as the minimum investment accepted in the Form D/A. _[BUIDL-D1, BUIDL-D3, BUIDL-D4]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[BUIDL-C15, BUIDL-D2]_
- **info** (disclosure): 5 of 6 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[BUIDL-D2, BUIDL-D3, BUIDL-D4, BUIDL-D5, BUIDL-D6]_
- **info** (issuer): Registry: "BlackRock USD Institutional Digital Liquidity Fund Ltd." is registered and active (529900P1LBVZISCTYK24). _[BUIDL-T4]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 116 mints (113,744), 0 burns (0), 6 transfers (12,739) among 33 addresses. _[BUIDL-C-logs]_
- **info** (supply): 2,269,231,500 tokens issued on Ethereum to date, 167,073,798 outstanding: 92.6% of all issuance has been redeemed. _[BUIDL-C12, BUIDL-C4]_

### OUSG

- **uncertain** (restrictions): The issuer's docs name 0xcf6958D69d535FD03BD6Df3F4fe6CDcd127D97df for this role; the token's KYC registry (token) is 0x56A5D911052323D688C731d516530878557463e7 at block 26537545. Ask the issuer which list decides who may hold OUSG. _[OUSG-C8, OUSG-D6]_
- **uncertain** (issuer): The issuer entity (Ondo I LP, Delaware, United States) is not confirmed by the registry answer: the registry answer names "OnDosis AB", not "Ondo I LP". Obtain a certificate of good standing. _[OUSG-T4]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[OUSG-C21, OUSG-D6]_
- **info** (control): Upgradeable: logic at 0x1ceb…f3ff, proxy admin 0xba80…f6d5 (contract, 1849 bytes). The issuer can change the token's rules without the holder's consent. _[OUSG-C5, OUSG-C6]_
- **info** (supply): Ethereum holds 41.1% of the issuer's stated total (Ondo: current TVL (all chains): $316,160,000). _[OUSG-C4, OUSG-C18, OUSG-D3]_
- **info** (disclosure): 6 of 6 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[OUSG-D1, OUSG-D2, OUSG-D3, OUSG-D4, OUSG-D5, OUSG-D6]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 2 mints (9,535), 2 burns (1,900), 3 transfers (9,732) among 5 addresses. _[OUSG-C-logs]_

### USDY

- **watch** (telegraph): Telegraph's balance for 0xc882b111a75c0c657fc507c04fbfcd2cc984f071 (0) differs from balanceOf at block 26537545 (95,218,846): rejected. _[USDY-T2, USDY-C15]_
- **uncertain** (disclosure): The issuer's disclosures disagree: Issuer domicile: the page names the issuer as "Ondo Global Markets (BVI) Limited, a British Virgin Islands business company", and its own fact table says "Issuer Domicile United States". _[USDY-D1, USDY-D2]_
- **info** (restrictions): A transfer from a holder to a fresh address would go through at block 26537545: the chain enforces no allowlist. _[USDY-C16, USDY-D3]_
- **info** (control): Upgradeable: logic at 0xea0f…7528, proxy admin 0x3ed6…4c19 (contract, 1849 bytes). The issuer can change the token's rules without the holder's consent. _[USDY-C5, USDY-C6]_
- **info** (disclosure): 6 of 7 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[USDY-D1, USDY-D2, USDY-D3, USDY-D4, USDY-D5, USDY-D6]_
- **info** (issuer): Registry: "Ondo Global Markets (BVI) Limited" is registered and active (984500Z0Q6A5E8BE2B61). _[USDY-T4]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 46 mints (1,151,373), 31 burns (3,114,255), 242 transfers (8,219,756) among 157 addresses. _[USDY-C-logs]_

### USTB

- **watch** (telegraph): Telegraph's balance for 0xb677a382df95060fcf0f4fe6e43736f86c23d045 (0) differs from balanceOf at block 26537545 (10,857): rejected. _[USTB-T2, USTB-C17]_
- **watch** (control): owner (0xad30…CA83) is a single key (no contract code, so no multisig); its role: Superstate admin: mints, allowlists and can force-burn (per Superstate docs). _[USTB-C7]_
- **uncertain** (disclosure): The issuer's disclosures disagree: Minimum investment: "$1,000,000" on the fund page, "$100,000 unless waived by Superstate" in the docs. _[USTB-D3, USTB-D4]_
- **uncertain** (issuer): The issuer entity (Superstate Services LLC, United States) is not confirmed by the registry answer: the registry answer gives no legal name. Obtain a certificate of good standing. _[USTB-T4]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[USTB-C18, USTB-D5]_
- **info** (control): Upgradeable: logic at 0xb3ac…588c, proxy admin 0xb9d2…2146 (contract, 1690 bytes). The issuer can change the token's rules without the holder's consent. _[USTB-C5, USTB-C6]_
- **info** (restrictions): The token's allowlist (0xBcBC…8D1f) is the contract the issuer's docs name. _[USTB-C11, USTB-D7]_
- **info** (supply): Ethereum holds 68.5% of the issuer's stated total (Superstate: assets under management (all networks): $658,517,321). _[USTB-C4, USTB-C15, USTB-D1]_
- **info** (disclosure): 5 of 7 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[USTB-D2, USTB-D4, USTB-D5, USTB-D6, USTB-D7]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 55 mints (2,288,657), 199 burns (4,505,870), 363 transfers (3,481,867) among 18 addresses. _[USTB-C-logs]_

### BENJI

- **watch** (telegraph): Telegraph's balance for 0xf7fedfbdc9400fb7de3363a555a5d45ed74fe8bc (0) differs from balanceOf at block 26537545 (16,115,763): rejected. _[BENJI-T2, BENJI-C8]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[BENJI-C9, BENJI-D4]_
- **info** (control): Upgradeable: logic at 0x20ca…f4c5. The issuer can change the token's rules without the holder's consent. _[BENJI-C5]_
- **info** (disclosure): 1 of 5 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[BENJI-D1]_
- **info** (issuer): Registry: "Franklin Templeton Trust" is registered and active (254900NKWTMXPL7XHW39). _[BENJI-T3]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 21 mints (11,960), 0 burns (0), 0 transfers (0) among 3 addresses. _[BENJI-C-logs]_

### WTGXX

- **watch** (identity): The token still calls itself "WisdomTree Government Money Market Digital Fund"; the issuer now names the fund "WisdomTree Treasury Money Market Digital Fund". Agreements must name the fund as the issuer does and identify the token by address. _[WTGXX-C1, WTGXX-D4]_
- **watch** (telegraph): Telegraph's supply answer (68,915,133,638) differs from totalSupply at block 26537545 (657,267,583) by 10385.0955%: rejected, the chain is used. _[WTGXX-T1, WTGXX-C4]_
- **watch** (telegraph): Telegraph's balance for 0x894bb63432e8c5865a50d6bc495fa70a765cbc84 (0) differs from balanceOf at block 26537545 (10,181,804): rejected. _[WTGXX-T2, WTGXX-C8]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[WTGXX-C9]_
- **info** (issuer): Registry: "WISDOMTREE DIGITAL TRUST" is registered and active (549300NY04UPBR9ODB18). _[WTGXX-T3]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 89 mints (1,464,512), 6 burns (3,376,000), 8 transfers (4,251,550) among 79 addresses. _[WTGXX-C-logs]_

### bIB01

- **act** (status): The issuer terminates bIB01 on 2026-12-31 (30 days after this memo); 45,327 tokens are still outstanding on Ethereum at block 26537545. _[bIB01-C4, bIB01-D2]_
- **watch** (telegraph): Telegraph's supply answer (68,915,124,137) differs from totalSupply at block 26537545 (45,327) by 152040457.8494%: rejected, the chain is used. _[bIB01-T1, bIB01-C4]_
- **watch** (control): burner (0x5F7A…a2aD) is a single key (no contract code, so no multisig); its role: can burn. _[bIB01-C15]_
- **watch** (status): Telegraph news mention: terminat. Read: "No news articles covering Backed Finance bTokens termination were found. No news articles covering Backed Finance bTokens termination were found." _[bIB01-T4]_
- **info** (restrictions): A transfer from a holder to a fresh address would go through at block 26537545: the chain enforces no allowlist (the issuer pages read say nothing either way). _[bIB01-C26]_
- **info** (control): Upgradeable: logic at 0x28a0…aeda, proxy admin 0xf205…5644 (contract, 1855 bytes). The issuer can change the token's rules without the holder's consent. _[bIB01-C5, bIB01-C6]_
- **info** (disclosure): 1 of 4 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[bIB01-D4]_
- **info** (issuer): Registry: "Backed Assets (JE) Limited" is registered and active (152608). _[bIB01-T3]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 0 mints (0), 0 burns (0), 7 transfers (0.0002) among 8 addresses. _[bIB01-C-logs]_

### bCSPX

- **act** (status): The issuer terminates bCSPX on 2026-12-31 (30 days after this memo); 3,343 tokens are still outstanding on Ethereum at block 26537545. _[bCSPX-C4]_
- **watch** (telegraph): Telegraph's supply answer (68,914,467,999) differs from totalSupply at block 26537545 (3,343) by 2061187603.378%: rejected, the chain is used. _[bCSPX-T1, bCSPX-C4]_
- **watch** (control): burner (0x5F7A…a2aD) is a single key (no contract code, so no multisig); its role: can burn. _[bCSPX-C15]_
- **info** (restrictions): A transfer from a holder to a fresh address would go through at block 26537545: the chain enforces no allowlist (the issuer pages read say nothing either way). _[bCSPX-C27]_
- **info** (control): Upgradeable: logic at 0x28a0…aeda, proxy admin 0xbbf5…0ae8 (contract, 1855 bytes). The issuer can change the token's rules without the holder's consent. _[bCSPX-C5, bCSPX-C6]_
- **info** (disclosure): 2 of 2 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[bCSPX-D1, bCSPX-D2]_
- **info** (issuer): Registry: "Backed Assets (JE) Limited" is registered and active (152608). _[bCSPX-T3]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 0 mints (0), 0 burns (0), 7 transfers (146.2184) among 6 addresses. _[bCSPX-C-logs]_

### USYC

- **watch** (telegraph): Telegraph's balance for 0xed96e247655361031aee6514cd1b89c7141b59d5 (0) differs from balanceOf at block 26537545 (20,683): rejected. _[USYC-T2, USYC-C17]_
- **watch** (control): owner (0x13FF…2dD6) is a single key (no contract code, so no multisig); its role: token owner. _[USYC-C7]_
- **info** (restrictions): Enforced on chain: a transfer from a holder to a fresh address reverts at block 26537545 ("reverted (no reason given)"). _[USYC-C18]_
- **info** (control): Upgradeable: logic at 0xbf0f…eb92. The issuer can change the token's rules without the holder's consent. _[USYC-C5]_
- **info** (disclosure): 5 of 5 quoted disclosures carry no date on the page; their date is the read date (2026-12-01) and the fetch time recorded. _[USYC-D1, USYC-D2, USYC-D3, USYC-D4, USYC-D5]_
- **info** (issuer): Registry: "Circle International Bermuda Limited" is registered and active (254900HOS8Z6JFRRCO30). _[USYC-T3]_
- **info** (activity): Blocks 26487146-26537545 (7 days): 8 mints (100,550,720), 5 burns (101,017,552), 3 transfers (100,408,388) among 4 addresses. _[USYC-C-logs]_

## Every Telegraph answer bought

| Key | Intent | Params | Miner (rank) | Receipt | Signal | Cost | Result |
|---|---|---|---|---|---|---|---|
| supply-BUIDL | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"BUIDL 0x7712c34205737192402172409a8F7ccef8aA2AEc on Ethereum"}` | 9002 (3) | `0xbb638b34c29660f2…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x017edfd99768227a3628beae4d5b9970f41f9f78c771f6b8cd1a594ed22566d5) | 0.01 | `{"total_supply":167073797.547549}` |
| registry-blackrock-buidl-ltd | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"BlackRock USD Institutional Digital Liquidity Fund Ltd.","jurisdiction":"British Virgin Islands"}` | 9002 (1) | `0x9a9426e1cc8ff344…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfd5ceab18fb5da411d7489814c72caff97062e2c3788b13dfb186d40a47219bb) | 0.01 | `{"legal_name":"BlackRock USD Institutional Digital Liquidity Fund Ltd.","registration_id":"529900P1LBVZISCTYK24","active":true,"jurisdiction":"VG","registered_a` |
| watch-BUIDL | REGULATORY_FILING_MONITOR_GENERAL | `{"entity":"BlackRock USD Institutional Digital Liquidity Fund","period":"last 12 months"}` | 84003 (1) | `0x303015635521e1b8…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x04991b3677fbd556c32d7eaf9b843887f47e5c5e1688bfc1f0e4f88f8489d0cb) | 0.01 | failed: the node could not read the answer into REGULATORY_FILING_MONITOR_GENERAL's response fields (result_ |
| holders-BUIDL | TOKEN_HOLDER_COUNT_GENERAL | `{"token":"0x7712c34205737192402172409a8F7ccef8aA2AEc","chain":"Ethereum"}` | 73102 (1) | `0xd365dae5b9a94b18…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x450ccccc7a8d3b28079ab3ebfec06bda5f4ec943e778e2966c6a35cea55beb08) | 0.01 | `{"token":"0x7712c34205737192402172409a8f7ccef8aa2aec","chain":"ethereum","holders_count":54,"token_symbol":"BUIDL"}` |
| supply-OUSG | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"OUSG 0x1B19C19393e2d034D8Ff31ff34c81252FcBbee92 on Ethereum"}` | 9002 (3) | `0xb22c72152f8ad9e1…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa3d52fc661459f30c353dd4dc5b506ecc55918f506458d7a3a0c52ebd3f62058) | 0.01 | `{"total_supply":1106567.1388933593}` |
| registry-ondo-i-lp | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Ondo I LP","jurisdiction":"Delaware, United States"}` | 9002 (1) | `0x07b3fee4bba58c7a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x435cee17f055d0dfc9d5bafc6b9ef826586ea39d106a4e310e8bd20345798013) | 0.01 | `{"legal_name":"OnDosis AB","registration_id":"549300GSVOLIE7XGGH45","active":false,"jurisdiction":"Delaware, United States","registered_address":"C/O GoCo House` |
| watch-OUSG | NEWS_SEARCH_GENERAL | `{"query":"Ondo Finance OUSG tokenized treasury fund"}` | 4433 (1) | `0xb9961b20d0ad16f7…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x9a9414d1892d3df0db97b321af5a4caffab31b176113571f2a4a040aba9d03d9) | 0.01 | `{"answer":"Recent coverage of Ondo Finance OUSG tokenized treasury fund includes: \"Tokenized Treasuries on the XRPL: Ondo’s OUSG Unlocks Institutional Finance ` |
| holders-OUSG | TOKEN_HOLDER_COUNT_GENERAL | `{"token":"0x1B19C19393e2d034D8Ff31ff34c81252FcBbee92","chain":"Ethereum"}` | 73102 (1) | `0x8eee935d312b616a…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x42e137d0084dbf3981ed6410001ec6370f82e32fa0a0babd4de3970c9425f470) | 0.01 | `{"token":"0x1b19c19393e2d034d8ff31ff34c81252fcbbee92","chain":"ethereum","holders_count":53,"token_symbol":"OUSG"}` |
| supply-USDY | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USDY 0x96F6eF951840721AdBF46Ac996b59E0235CB985C on Ethereum"}` | 9002 (3) | `0x4c5a0cac42321702…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xe1c92344ca25810e044450b594e1d5660bae59ea19113a5a2edcfc7014864fed) | 0.01 | `{"total_supply":1100329049.4957101}` |
| registry-ondo-global-markets-bvi | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Ondo Global Markets (BVI) Limited","jurisdiction":"British Virgin Islands"}` | 9002 (1) | `0x51fb12755e3f59de…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6d8f406739fa2e9cd2d5dda45f2502e74962a69e9323422aa73f54e89cb1b625) | 0.01 | `{"legal_name":"Ondo Global Markets (BVI) Limited","registration_id":"984500Z0Q6A5E8BE2B61","active":true,"jurisdiction":"British Virgin Islands","registered_add` |
| watch-USDY | NEWS_SEARCH_GENERAL | `{"query":"Ondo USDY tokenized note"}` | 4433 (1) | `0x22adb6696ba0818e…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x132ddc9efceb2791bd49a64cded5cae959c02415f81f5e3685b8c6090872b4ae) | 0.01 | `{"answer":"Recent coverage of Ondo USDY tokenized note includes: \"Ondo Moves USDY to Continuous Pricing for Weekend Yield Accrual\" (TOKENPOST, 3 November 2026` |
| holders-USDY | TOKEN_HOLDER_COUNT_GENERAL | `{"token":"0x96F6eF951840721AdBF46Ac996b59E0235CB985C","chain":"Ethereum"}` | 73102 (1) | `0xffcf4b8981486612…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x261943269f2ceeb128034e08d7a886228093d101f43545221cd8419e6e165bc8) | 0.01 | `{"token":"0x96f6ef951840721adbf46ac996b59e0235cb985c","chain":"ethereum","holders_count":1378,"token_symbol":"USDY"}` |
| supply-USTB | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USTB 0x43415eB6ff9DB7E26A15b704e7A3eDCe97d31C4e on Ethereum"}` | 9002 (3) | `0x4967f11a021ccebf…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8a29d279a48d8d7601efee83b047a7d852da15217b1910858a6929e3544ff800) | 0.01 | `{"total_supply":39899701.772918}` |
| registry-superstate-services-llc | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Superstate Services LLC","jurisdiction":"United States"}` | 9002 (1) | `0x16a5a11be8dcaee5…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8156afd45f04844469499f38c1fc6e2b2e5723db683af889ae3264ba3821d987) | 0.01 | `{"legal_name":null,"registration_id":null,"active":false,"jurisdiction":"US","registered_address":null,"incorporated":null}` |
| watch-USTB | REGULATORY_FILING_MONITOR_GENERAL | `{"entity":"Superstate Short Duration US Government Securities Fund USTB","period":"last 12 months"}` | 84003 (1) | `0xb9e557d3351f28bf…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xfdfa4cada71302e225f803685c53ae8fdbd8eb4c8884e59241486ee3a55ba34c) | 0.01 | failed: the node could not read the answer into REGULATORY_FILING_MONITOR_GENERAL's response fields (result_ |
| holders-USTB | TOKEN_HOLDER_COUNT_GENERAL | `{"token":"0x43415eB6ff9DB7E26A15b704e7A3eDCe97d31C4e","chain":"Ethereum"}` | 73102 (1) | `0x66551544797de8d3…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8c407aa60420c0d2ec6e56a57e5d1b3a297599def4c946dc6521153fdb62c186) | 0.01 | `{"token":"0x43415eb6ff9db7e26a15b704e7a3edce97d31c4e","chain":"ethereum","holders_count":80,"token_symbol":"USTB"}` |
| supply-BENJI | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"BENJI 0x3DDc84940Ab509C11B20B76B466933f40b750dc9 on Ethereum"}` | 9002 (3) | `0xf7f9358fe1bbae79…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6daa3b2c82d1e70890caadd4332fb9698be7a6821546be4e23b1b2a981648d53) | 0.01 | `{"total_supply":16121122.884960897}` |
| registry-franklin-templeton-trust | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Franklin Templeton Trust","jurisdiction":"United States"}` | 9002 (1) | `0xbcfbbaa7149e6166…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2bf0f75bef3d58064207bc07aa233b0c24566819839a9f7083b55c962bd334e8) | 0.01 | `{"legal_name":"Franklin Templeton Trust","registration_id":"254900NKWTMXPL7XHW39","active":true,"jurisdiction":"US","registered_address":"C/O Corporation Servic` |
| watch-BENJI | REGULATORY_FILING_MONITOR_GENERAL | `{"entity":"Franklin OnChain U.S. Government Money Fund FOBXX","period":"last 12 months"}` | 84003 (1) | `0x55fc2620684f86ff…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf12a30cfca222b7a48452958d3abe8a7fa40a67c4a8faad225e95e45c30169ce) | 0.01 | failed: the node could not read the answer into REGULATORY_FILING_MONITOR_GENERAL's response fields (result_ |
| supply-WTGXX | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"WTGXX 0x1feCF3d9d4Fee7f2c02917A66028a48C6706c179 on Ethereum"}` | 154005 (1) | `0x8d4fa55e233082aa…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2bad636ff123684c47432ee6288d94ac6f98045d213ce2fc27f09f9b02991b46) | 0.01 | `{"total_supply":68915133637.65622}` |
| registry-wisdomtree-digital-trust | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"WisdomTree Digital Trust","jurisdiction":"United States"}` | 9002 (1) | `0x62e7571e8b3495c8…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x85ee7bcdbe42dbf5a20c3f05350ef4fdb0c9f19653903b3f3c5ccb20e6eee1f4) | 0.01 | `{"legal_name":"WISDOMTREE DIGITAL TRUST","registration_id":"549300NY04UPBR9ODB18","active":true,"jurisdiction":"US","registered_address":"C/O Corporation Servic` |
| watch-WTGXX | REGULATORY_FILING_MONITOR_GENERAL | `{"entity":"WisdomTree Treasury Money Market Digital Fund WTGXX","period":"last 12 months"}` | 84003 (1) | `0x529cdb7b8bf266ad…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x4732f9bc60ed55b11f0adfe7ef992b459a0a4ed411f3bd7aaedd16f7fca5ccb3) | 0.01 | failed: the node could not read the answer into REGULATORY_FILING_MONITOR_GENERAL's response fields (result_ |
| supply-bIB01 | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"bIB01 0xCA30c93B02514f86d5C86a6e375E3A330B435Fb5 on Ethereum"}` | 154005 (1) | `0x5e19bcdba0627cd4…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xdca3229ac4d0e36590a51e9e29bc80aa347be0c43c1564a1da955d2de6709ce2) | 0.01 | `{"total_supply":68915124136.50822}` |
| registry-backed-assets-je | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Backed Assets (JE) Limited","jurisdiction":"Jersey"}` | 9002 (1) | `0x3c15feea82c5a3ad…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x589d48cddde9900a10b79e391656d5eb3bef41628d9836104c7b11288b2a6d21) | 0.01 | `{"legal_name":"Backed Assets (JE) Limited","registration_id":"152608","active":true,"jurisdiction":"Jersey","registered_address":"First Floor, La Chasse Chamber` |
| watch-bIB01 | NEWS_SEARCH_GENERAL | `{"query":"Backed Finance bTokens termination"}` | 4433 (1) | `0x124f4386b32c8df3…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x6f443649f0d505c37b9386a95f18c09dae0675a6650fd336e253a2fdfc94baf0) | 0.01 | `{"answer":"No news articles covering Backed Finance bTokens termination were found.","result_count":0,"sources":["Reuters","Bitcoin News","GOV.UK","Benzinga","C` |
| supply-bCSPX | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"bCSPX 0x1e2c4fb7ede391d116e6b41cd0608260e8801d59 on Ethereum"}` | 154005 (1) | `0xaa46eecb54948e33…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x7ccea045d5b076e38f9367f26947935264dca4220abb671bb1ed6aea98221b53) | 0.01 | `{"total_supply":68914467998.656}` |
| watch-bCSPX | NEWS_SEARCH_GENERAL | `{"query":"Backed bCSPX tokenized S&P 500 ETF"}` | 4433 (1) | `0xcff850198a97a4cd…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x889e46cd307052fbbd83c94a3730400db9056d8af3c167e4857b5a2825af377b) | 0.01 | `{"answer":"Recent coverage of Backed bCSPX tokenized S&P 500 ETF includes: \"How BlackRock’s S&P 500 UCITS ETF got tokenised\" (ETF Stream, 13 March 2023).","re` |
| supply-USYC | TOKEN_TOTAL_SUPPLY_VERIFY_GENERAL | `{"token":"USYC 0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b on Ethereum"}` | 9002 (3) | `0x17f27f38c6b69166…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xf5732f123e60e8c701a792d1f367eaa3b8ee23d71d91e707687ed4bfaec16b56) | 0.01 | `{"total_supply":28445111.371168}` |
| registry-circle-international-bermuda | CORPORATE_REGISTRY_LOOKUP_GENERAL | `{"company":"Circle International Bermuda Limited","jurisdiction":"Bermuda"}` | 9002 (1) | `0x58d88a7e3a671c12…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x211b0106dd3f82e7691c76fb844f0ae2f238f65945e5c0a314b136a67f9cd837) | 0.01 | `{"legal_name":"Circle International Bermuda Limited","registration_id":"254900HOS8Z6JFRRCO30","active":true,"jurisdiction":"BM","registered_address":"C/O Aester` |
| watch-USYC | NEWS_SEARCH_GENERAL | `{"query":"Circle USYC tokenized money market fund"}` | 4433 (1) | `0x716d43c57b9b6c17…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xa12060cfb4649b303a06506efea110290197d8faee11f5f1cc3a0e9bec14914c) | 0.01 | `{"answer":"News coverage of Circle USYC tokenized money market fund could not be searched because the news index did not respond.","result_count":0,"sources":["` |
| balance-BUIDL | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0xed71aa0da4fdba512ffa398fcff9db8c49a5cf72","chain":"Ethereum","token":"0x7712c34205737192402172409a8F7ccef8aA2AEc"}` | 7107303 (1) | `0xca7b327064e92903…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8d665ddbf408d4a4f646954b12ff96817a4a1753316f259ffa1921b39e475a33) | 0.01 | `{"address":"0xed71aa0da4fdba512ffa398fcff9db8c49a5cf72","chain":"ethereum","balance":55177283.68,"token_symbol":"BUIDL","as_of":"2026-12-01T20:32:37.476Z"}` |
| balance-OUSG | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0x391897d4a5fddcb9e66a8cb837cfbfd6e918a437","chain":"Ethereum","token":"0x1B19C19393e2d034D8Ff31ff34c81252FcBbee92"}` | 7107303 (1) | `0xc1f87b1ab37f73b8…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xeccc6b23afa078ccb73d0e0221c01de190c0b2de4d394076566b46ec228b999f) | 0.01 | `{"address":"0x391897d4a5fddcb9e66a8cb837cfbfd6e918a437","chain":"ethereum","balance":65856.581091,"token_symbol":"OUSG","as_of":"2026-12-01T20:32:47.228Z"}` |
| balance-USDY | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0xc882b111a75c0c657fc507c04fbfcd2cc984f071","chain":"Ethereum","token":"0x96F6eF951840721AdBF46Ac996b59E0235CB985C"}` | 7107303 (1) | `0xe7db12c86b05e814…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x2cf9292d2650645e7387c191b3cd380a5a8046d5eefca6f6b0543e9670c7ba32) | 0.01 | `{"address":"0x96f6ef951840721adbf46ac996b59e0235cb985c","chain":"ethereum","balance":0,"token_symbol":"ETH","as_of":"2026-12-01T20:32:55.862Z"}` |
| balance-USTB | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0xb677a382df95060fcf0f4fe6e43736f86c23d045","chain":"Ethereum","token":"0x43415eB6ff9DB7E26A15b704e7A3eDCe97d31C4e"}` | 7107303 (1) | `0x0f7185f49ca7be8e…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xc8c027355d5fff046b7098f8ebaa53ba7f17077f4fe1b4917fe5caf9b1073221) | 0.01 | `{"address":"0x43415eb6ff9db7e26a15b704e7a3edce97d31c4e","chain":"ethereum","balance":0,"token_symbol":"ETH","as_of":"2026-12-01T20:33:21.943Z"}` |
| balance-BENJI | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0xf7fedfbdc9400fb7de3363a555a5d45ed74fe8bc","chain":"Ethereum","token":"0x3DDc84940Ab509C11B20B76B466933f40b750dc9"}` | 7107303 (1) | `0x081a362790c41d86…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0xbbe7c83a6037267a9c2d9dda83747d7a040e093ac5ceb97b816a4d6dc6b23151) | 0.01 | `{"address":"0x3ddc84940ab509c11b20b76b466933f40b750dc9","chain":"ethereum","balance":0,"token_symbol":"ETH","as_of":"2026-12-01T20:33:50.794Z"}` |
| balance-WTGXX | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0x894bb63432e8c5865a50d6bc495fa70a765cbc84","chain":"Ethereum","token":"0x1feCF3d9d4Fee7f2c02917A66028a48C6706c179"}` | 7107303 (1) | `0xb708ea4125e56eaf…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x025a424d3f8b3a28b0596992b265b1091bf6ece2eb05e74b9250d71de2f4348a) | 0.01 | `{"address":"0x1fecf3d9d4fee7f2c02917a66028a48c6706c179","chain":"ethereum","balance":0,"token_symbol":"ETH","as_of":"2026-12-01T20:34:15.271Z"}` |
| balance-bIB01 | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0x8f10b468b06c6fd214b65f87778827f7d113f996","chain":"Ethereum","token":"0xCA30c93B02514f86d5C86a6e375E3A330B435Fb5"}` | 7107303 (1) | `0xa49ae68ee8cb2651…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x05150de2f564294de69d33efdecad134e6e4262b33e04dd9d8b41320cdd4612e) | 0.01 | `{"address":"0x8f10b468b06c6fd214b65f87778827f7d113f996","chain":"ethereum","balance":0,"token_symbol":"bIB01","as_of":"2026-12-01T20:34:39.305Z"}` |
| balance-bCSPX | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0x5f7a4c11bde4f218f0025ef444c369d838ffa2ad","chain":"Ethereum","token":"0x1e2c4fb7ede391d116e6b41cd0608260e8801d59"}` | 7107303 (1) | `0xc7e05a8c6c1b7c25…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x159091ae2a75051b32009a91906a8b0e968d3cc9d0bafd85fb5669fa7ae9ab91) | 0.01 | `{"address":"0x5f7a4c11bde4f218f0025ef444c369d838ffa2ad","chain":"ethereum","balance":3333.499675,"token_symbol":"bCSPX","as_of":"2026-12-01T20:34:48.597Z"}` |
| balance-USYC | WALLET_BALANCE_CHECK_GENERAL | `{"address":"0xed96e247655361031aee6514cd1b89c7141b59d5","chain":"Ethereum","token":"0x136471a34f6ef19fE571EFFC1CA711fdb8E49f2b"}` | 7107303 (1) | `0x3a093c3092d20b05…` | [signal](https://devnode.telegraphprotocol.com/engine/v1/signal/0x8ab8bd06c79298d1bef2062337ae8c753d52ae3594d7497328b1b64067caabe1) | 0.01 | `{"address":"0x136471a34f6ef19fe571effc1ca711fdb8e49f2b","chain":"ethereum","balance":0,"token_symbol":"ETH","as_of":"2026-12-01T20:34:56.595Z"}` |
