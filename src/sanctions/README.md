# Truvian Sanctions miner

Serves `SANCTIONS_SCREENING_MATCH_GENERAL` on Telegraph: is this person, entity,
vessel or crypto address on a sanctions list? The scored field is `matched`.
Descriptor: `telegraph/truvian-sanctions-miner.yaml`. Live at
`https://truth.truvian.xyz/sanctions/screen?name=...`.

## Lists

| List | Publisher | File |
|---|---|---|
| OFAC SDN, with aliases | US Treasury, Office of Foreign Assets Control | `SDN.CSV`, `ALT.CSV` (sanctionslistservice.ofac.treas.gov) |
| OFAC consolidated non-SDN | US Treasury, OFAC | `CONS_PRIM.CSV`, `CONS_ALT.CSV` |
| UN Security Council Consolidated List | United Nations | `scsanctions.un.org/resources/xml/en/consolidated.xml` |
| UK Sanctions List | UK FCDO | `sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv` |

Each list is downloaded at start and every 6 hours, and the copy is saved in
`SANCTIONS_CACHE_DIR`. A publisher that is down keeps the last saved copy; the
answer always names the lists checked and the date each was published. The EU
consolidated list (webgate.ec.europa.eu) is not included: its download returned
a "server temporarily unavailable" page on 17 Dec 2026; add it once it serves.

## Matching

- Names are normalised (accents, case, punctuation, apostrophes), and words that
  carry no identity are dropped: Arabic particles (`al`, `bin`, `abu` is kept),
  and legal forms (`LLC`, `PJSC`, `GmbH`, ...).
- A word matches the same word or a close spelling (Jaro-Winkler 0.94 or more,
  words of four letters or more): `Assad`/`Asad` match, `Maria`/`Mario` do not.
- A name matches a listed name when every word of the shorter has a counterpart
  in the longer and the longer has at most one word left over (a patronymic or
  second surname), or when both are the same single word (`Hizballah`).
- One word never matches part of a longer name: `Putin` alone is not a match,
  and the answer asks for the full name.
- Weak aliases (OFAC's quoted a.k.a.s in the remarks, the UK's "low quality"
  aliases, the UN's "Low" quality aliases) are shown under `possible_matches`,
  never as a match.
- OFAC-listed digital currency addresses are matched exactly; EVM addresses in
  any letter case.

Removed listings are not matches: Tornado Cash and its addresses were delisted
by OFAC in March 2025 and screen clear.

## Run and test

```bash
npx tsx src/sanctions/miner.ts                 # port SANCTIONS_MINER_PORT (8796)
npx tsx src/scripts/test-sanctions.ts          # offline rules + live lists
OFFLINE=1 npx tsx src/scripts/test-sanctions.ts
```

Deployed on the scorer VPS as the `truvian-sanctions` systemd unit (DynamicUser,
read-only system, `StateDirectory=truvian-sanctions` for the saved lists),
behind nginx at `/sanctions/`.
