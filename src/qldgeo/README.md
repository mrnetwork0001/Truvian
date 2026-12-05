# Queensland gold and mining geology reports (RESEARCH_QUERY_GENERAL)

A Truvian specialist miner that answers questions about Queensland gold
workings with the Geological Survey of Queensland's open company exploration
reports. Built for **Gold Rush** (another Season II team's app, which asks
every gold, mining, geology or Queensland specialist on
`RESEARCH_QUERY_GENERAL` about a working picked on its map; its doc listed
"detailed geological reports" as covered by no miner) and for any other app.

```
GET  /research?question=...      (what the YAML declares)
POST /research  {"question": "..."}
GET  /health
```

`npm run qld-geo-miner` (port `QLD_GEO_MINER_PORT`, default 8805). Deployed as
pm2 `truvian-qld-geo-miner` behind `https://miner.truvian.xyz/qld-geo/`;
descriptor `telegraph/truvian-qld-geo-miner.yaml`.

## What it answers

Name a working, goldfield or town (or give a GSQ site number) and it returns:

- `answer`: one paragraph that names the working and the number of reports
  found, then the five most relevant (CR number, year, title with its permit,
  GSQ link), the reporting holders in a sentence of their own, and what the
  answer does not cover. When nothing matches it says
  "No GSQ company report found: ..." rather than guess.
- `sources` / `source_count`: the GSQ Open Data Portal pages of the listed
  reports, then the GSQ mineral occurrence query that located the working.
- `brief`: e.g. "275 GSQ company reports for Mountain Maid (site 42091)".
- `exploration[]`: up to 10 rows, `record_type: company_report`, with
  `record_id`, `cr_number`, `title`, `year`, `holder`, `tenure`,
  `report_type`, `commodities`, `relation` (`contains_site_point` when the
  report's mapped area contains the site) and `source_url`. Gold Rush shows
  these in its "Exploration, resources and access near the site" table.
- `site_no` (echoing the asked site, so Gold Rush keeps the rows),
  `company_reports_found`, `matched_by`, `dataset`, `caveats`.

Gold Rush's own question, "Tell me about the Mountain Maid gold mine (site
42091) near Mungana, Queensland: who owned it, ...", is parsed exactly; free
questions ("GSQ company reports for the Palmer River goldfield", "exploration
around Croydon") are parsed by pattern.

## How it finds reports

1. **The working's location** from the GSQ mines and mineral occurrence record
   (MINOCC, the Queensland Government ArcGIS layer Gold Rush also uses): by
   site number, otherwise by exact name (MOUNT/MT both ways), narrowed by
   "near ..." and then the largest gold record of that name.
2. **Reports** from the GSQ Open Data Portal (CKAN with ckanext-spatial),
   company reports only (`dataset_type:report`, `cr*`): those whose mapped
   bounding box intersects a ~55 m box around the site (`ext_bbox`), and those
   whose title names the working (a same-name working more than ~11 km away
   is left out). With no MINOCC match it searches by title only.
3. **Ranking**, fully deterministic: named and covering the site; named and
   within ~11 km; covering the site and naming its map sheet or nearest town;
   covering the site. Then gold among the report's commodities, the smallest
   mapped area, the newest year and the CR number. The leading 30 are read in
   full (holder, permit, report type, area polygon) and those whose polygon
   contains the site move first; at most two per permit lead the list of 10.

No floats in the response (coordinates are decimal strings as MINOCC gives
them, box arithmetic is in integer micro-degrees), nothing taken from the
clock, and the same portal state gives a byte-identical response. Answers are
cached for an hour, upstream reads for 6 to 24 hours; each upstream call times
out after 20 s.

## Limits

- Catalogue records only: report number, title, permit, reporting holder (as
  the portal records it, sometimes an agent or "SELF EMPLOYED"), year,
  commodities and mapped area. Production, ownership and closure are not read
  from the report text, and the answer says so.
- A report "covers" a working when the portal's bounding box contains it; the
  polygon check runs on the 30 leading reports only.
- Most reports are about an exploration permit around a working, not the
  working alone.
- The report pages (`/data/report/crNNNNNN`) answer scripts with a browser
  check; the machine-readable record is at `api_url` (CKAN `package_show`).
- Questions outside Queensland geology and mining (crypto mining, other states
  and countries, unrelated subjects), or naming no working, get a short direct
  answer from NVIDIA Nemotron 3.5 Super (`src/qldgeo/general.ts`, temperature
  0, thinking off), marked `in_scope: false` and `answered_by`, with no
  sources, and the answer says it is the model's own knowledge. If the model
  does not answer, the plain out-of-scope reply is returned instead. Why: on
  5 Dec the node validated registration 6349 with five general research
  questions; the empty replies scored 0 of 5 and it was rejected.
- A general question that quotes a paper or release by title is answered from
  that work's Crossref record (authors, year, venue, abstract where deposited)
  when a record's title matches exactly; the DOI is the one source and the
  answer says so. Synthesis, evaluation and comparison questions get a fuller
  answer (220 to 380 words). Why: the second validation (5 Dec) scored 1 of 5;
  Nemotron had guessed two authors for a paper Crossref lists with five, and
  answered "comprehensive synthesis" questions in 120 words.
- A site answer opens with the MINOCC record itself: status, gold size band,
  extent of workings and date of entry. Asked when a working was last worked,
  closed, or what gold was worth then, it says the public record gives no such
  year and gives no price. The full MINOCC database with years worked
  (`ds000004`) refuses scripted downloads, so it is not used.

`npm run test:qld-geo` runs the offline checks and then live questions about
Mountain Maid, Mount Morgan, Gympie, Croydon, Palmer River and Charters
Towers, a working that does not exist and out-of-scope questions
(`QLD_GEO_OFFLINE=1` for the offline part only).
`npx tsx src/scripts/validate-miner-yaml.ts telegraph/truvian-qld-geo-miner.yaml --gold-rush`
runs the free pre-registration checks on the descriptor.

Data: Geological Survey of Queensland, CC BY 4.0.
