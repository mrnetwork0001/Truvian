#!/usr/bin/env python3
"""
Build data/abs-io/2023-24/ from the ABS Australian National Accounts:
Input-Output Tables, 2023-24 financial year (cat. 5209.0.55.001).

Stdlib only (zipfile + xml.etree parse the XLSX files; openpyxl and pandas
are not needed). Run with the isolated interpreter:

    python3 -I src/scripts/build_abs_io.py --download-dir <dir> --out data/abs-io/2023-24 [--download]
    python3 -I src/scripts/build_abs_io.py --selftest    (offline: parses a tiny synthetic XLSX)

What it does
  * downloads (or reads from --download-dir) the five ABS files it relies on
    and records each URL, HTTP status, byte count, sha256 and download time;
  * parses Table 5 (industry-by-industry flow table, $m), Table 6 (direct
    requirement coefficients, $ per $100 of output), Table 7 (total
    requirement coefficients, $ per $100 of output) and Table 20 (employment
    by industry, '000 persons) into 115 x 115 matrices;
  * parses the ABS IOIG(2022) to ANZSIC06 concordance, which is the only
    source of the everyday industry names the API maps to IOIG codes;
  * checks the parsed tables against each other:
      - Table 6 coefficient x total industry output reproduces the Table 5
        intermediate flow for every one of the 13,225 cells;
      - the Leontief inverse (I - A)^-1 computed here by Gauss-Jordan
        elimination equals Table 7 / 100 within rounding;
      - Table 7 / 100 satisfies L = I + A L;
      - Table 5 columns add up (intermediate use + primary inputs = output;
        final use categories = total final uses; intermediate + final =
        total supply);
      - Table 20 FTE = full-time + 50% part-time;
      - every one of the 115 IOIG codes has at least one ANZSIC06 class in
        the concordance, and every colloquial alias below points at an
        ANZSIC06 class that the ABS concordance really places in the IOIG
        named beside it;
  * writes the JSON files and provenance.json.

Nothing here is typed in by hand except the list of colloquial aliases at
the bottom: the matrices, names, codes and concordance all come from the
ABS files. The build fails (non-zero exit) if any check fails.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL_NS = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
UA = 'Truvian intelligence (+https://truvian.xyz)'
ABS = 'https://www.abs.gov.au/statistics/economy/national-accounts/australian-national-accounts-input-output-tables'
RELEASE_PAGE = ABS + '/2023-24'
METHOD_PAGE = 'https://www.abs.gov.au/methodologies/australian-national-accounts-input-output-tables-methodology/2023-24'

SOURCES = [
    {
        'key': 'table5',
        'name': 'ABS Table 5. Industry by industry flow table (direct allocation of imports), 2023-24',
        'url': ABS + '/2023-24/520905500105.xlsx',
        'filename': '520905500105.xlsx',
        'sheet': 'Table 5',
    },
    {
        'key': 'table6',
        'name': 'ABS Table 6. Direct requirement coefficients (direct allocation of imports), 2023-24',
        'url': ABS + '/2023-24/520905500106.xlsx',
        'filename': '520905500106.xlsx',
        'sheet': 'Table 6',
    },
    {
        'key': 'table7',
        'name': 'ABS Table 7. Total requirement coefficients (direct allocation of imports), 2023-24',
        'url': ABS + '/2023-24/520905500107.xlsx',
        'filename': '520905500107.xlsx',
        'sheet': 'Table 7',
    },
    {
        'key': 'table20',
        'name': 'ABS Table 20. Employment by industry, 2023-24',
        'url': ABS + '/2023-24/520905500120.xlsx',
        'filename': '520905500120.xlsx',
        'sheet': 'Table 20',
    },
    {
        'key': 'concordance',
        'name': 'ABS Industry and Product Concordance Tables 2023-24: IOIG(2022) to ANZSIC06',
        'url': METHOD_PAGE + '/Industry%20and%20Product%20Concordance%20Tables%202023-24.xlsx',
        'filename': 'concordance.xlsx',
        'sheet': 'IOIG(2022) to ANZSIC06',
    },
]
REFERENCE_PAGES = [
    {'key': 'release_page', 'name': 'ABS release page: Australian National Accounts: Input-Output Tables, 2023-24 financial year', 'url': RELEASE_PAGE, 'filename': 'release.html'},
    {'key': 'methodology_page', 'name': 'ABS methodology: Australian National Accounts: Input-Output Tables methodology, 2023-24 financial year', 'url': METHOD_PAGE, 'filename': 'methodology.html'},
]

FINAL_DEMAND = [
    ('households_fce', 'Q1', 'Households Final Consumption Expenditure'),
    ('general_government_fce', 'Q2', 'General Government Final Consumption Expenditure'),
    ('private_gfcf', 'Q3', 'Private Gross Fixed Capital Formation'),
    ('public_corporations_gfcf', 'Q4', 'Public Corporations Gross Fixed Capital Formation'),
    ('general_government_gfcf', 'Q5', 'General Government Gross Fixed Capital Formation'),
    ('changes_in_inventories', 'Q6', 'Changes in Inventories'),
    ('exports', 'Q7', 'Exports of Goods and Services'),
]

# IOIG 1203 and 1204 are combined into IOIG 1205 in the published tables
# (ABS methodology, Confidentiality: "combination of Input-Output Industry
# Groups (IOIGs) and Input-Output Product Groups (IOPGs) 1203 and 1204 into
# 1205"). The concordance still lists 1203 and 1204 separately.
CONCORDANCE_MERGE = {'1203': '1205', '1204': '1205'}

RELEASE_DATE = '2026-03-25'
RELEASE_DATETIME = '2026-03-25T11:30:00+11:00'
NEXT_RELEASE = '2027-03-24'


# --------------------------------------------------------------------------
# XLSX reading (zipfile + ElementTree)
# --------------------------------------------------------------------------
def col_index(letters):
    n = 0
    for ch in letters:
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def col_letters(idx):
    s = ''
    idx += 1
    while idx:
        idx, r = divmod(idx - 1, 26)
        s = chr(65 + r) + s
    return s


def read_xlsx(path):
    """Return {sheet name: {row number: {column letters: text value}}}."""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        shared = []
        if 'xl/sharedStrings.xml' in names:
            root = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in root.findall(NS + 'si'):
                shared.append(''.join(t.text or '' for t in si.iter(NS + 't')))
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        rmap = {r.get('Id'): r.get('Target') for r in rels}
        sheets = {}
        for s in wb.iter(NS + 'sheet'):
            tgt = rmap[s.get(REL_NS + 'id')]
            if tgt.startswith('/'):
                tgt = tgt.lstrip('/')
            elif not tgt.startswith('xl/'):
                tgt = 'xl/' + tgt
            root = ET.fromstring(z.read(tgt))
            rows = {}
            for r in root.iter(NS + 'row'):
                cells = {}
                for c in r.findall(NS + 'c'):
                    ref = c.get('r')
                    col = re.match(r'[A-Z]+', ref).group(0)
                    t = c.get('t')
                    v = c.find(NS + 'v')
                    if t == 's' and v is not None:
                        val = shared[int(v.text)]
                    elif t == 'inlineStr':
                        val = ''.join(x.text or '' for x in c.iter(NS + 't'))
                    else:
                        val = v.text if v is not None else None
                    if val is not None and str(val).strip() != '':
                        cells[col] = str(val)
                if cells:
                    rows[int(r.get('r'))] = cells
            sheets[s.get('name')] = rows
        return sheets


def fnum(s, what=''):
    if s is None or str(s).strip() == '':
        raise ValueError('missing number ' + what)
    try:
        return float(str(s).replace(',', ''))
    except ValueError:
        raise ValueError('not a number %r %s' % (s, what))


def r6(x):
    v = round(float(x), 6)
    return 0.0 if v == 0 else v


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def iso_utc(ts):
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def fetch(url, dest, timeout=120):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        status = res.status
        data = res.read()
        final_url = res.geturl()
    with open(dest, 'wb') as f:
        f.write(data)
    return status, len(data), final_url


def ensure_downloads(download_dir, refresh=False, with_pages=True):
    """Download every source into download_dir if missing (or refresh). Returns the manifest."""
    os.makedirs(download_dir, exist_ok=True)
    manifest_path = os.path.join(download_dir, 'manifest.json')
    manifest = {}
    if os.path.exists(manifest_path) and not refresh:
        with open(manifest_path, encoding='utf-8') as f:
            manifest = json.load(f)
    items = list(SOURCES) + (list(REFERENCE_PAGES) if with_pages else [])
    for it in items:
        dest = os.path.join(download_dir, it['filename'])
        if refresh or not os.path.exists(dest):
            status, nbytes, final_url = fetch(it['url'], dest)
            manifest[it['key']] = {
                'url': it['url'], 'final_url': final_url, 'http_status': status,
                'bytes': nbytes, 'sha256': sha256_file(dest),
                'downloaded_at': iso_utc(os.path.getmtime(dest)),
            }
            print('downloaded %s (%d bytes, HTTP %s)' % (it['filename'], nbytes, status))
    for it in items:
        dest = os.path.join(download_dir, it['filename'])
        if not os.path.exists(dest):
            raise SystemExit('missing %s in %s; run with --download' % (it['filename'], download_dir))
        m = manifest.setdefault(it['key'], {'url': it['url'], 'final_url': it['url'], 'http_status': None})
        m['bytes'] = os.path.getsize(dest)
        m['sha256'] = sha256_file(dest)
        m['downloaded_at'] = iso_utc(os.path.getmtime(dest))
        m['path_used'] = it['filename']
    with open(manifest_path, 'w', encoding='utf-8') as f:
        json.dump(manifest, f, indent=2)
    return manifest


# --------------------------------------------------------------------------
# Parsing the ABS tables
# --------------------------------------------------------------------------
def industry_columns(sh, sheet_name):
    """The 115 IOIG columns: row 1 holds the 4-digit IOIG codes, row 2 the names."""
    row1 = sh.get(1, {})
    cols = [c for c in sorted(row1, key=col_index) if re.fullmatch(r'\d{4}', row1[c].strip())]
    if len(cols) != 115:
        raise ValueError('%s: expected 115 IOIG columns, found %d' % (sheet_name, len(cols)))
    codes = [row1[c].strip() for c in cols]
    names = [' '.join((sh.get(2, {}).get(c) or '').split()) for c in cols]
    if not all(names):
        raise ValueError('%s: missing industry names in row 2' % sheet_name)
    return cols, codes, names


def find_row(sh, label, start=3):
    """The row number whose column B equals label, or None if the sheet has no such row."""
    hits = []
    for rn in sorted(sh):
        if rn < start:
            continue
        b = ' '.join((sh[rn].get('B') or '').split())
        if b == label:
            hits.append(rn)
    if len(hits) > 1:
        raise ValueError('expected at most one row labelled %r, found %d' % (label, len(hits)))
    return hits[0] if hits else None


def labelled_row(sh, label, start=3):
    rn = find_row(sh, label, start)
    if rn is None:
        raise ValueError('expected one row labelled %r, found none' % label)
    return rn


def industry_rows(sh, cols, codes, names, sheet_name):
    """Rows between the header and 'Total Intermediate Use' whose column A is an IOIG code."""
    t1 = find_row(sh, 'Total Intermediate Use')
    rows = []
    for rn in sorted(sh):
        if rn < 4 or (t1 is not None and rn >= t1):
            continue
        a = (sh[rn].get('A') or '').strip()
        if re.fullmatch(r'\d{3,4}', a):
            rows.append(rn)
    if len(rows) != 115:
        raise ValueError('%s: expected 115 industry rows, found %d' % (sheet_name, len(rows)))
    row_codes = [(sh[rn].get('A') or '').strip().zfill(4) for rn in rows]
    if row_codes != codes:
        raise ValueError('%s: row codes do not match the column header codes' % sheet_name)
    row_names = [' '.join((sh[rn].get('B') or '').split()) for rn in rows]
    if row_names != [' '.join(n.split()) for n in names]:
        raise ValueError('%s: row names do not match the column header names' % sheet_name)
    return rows


def parse_table5(sheets):
    sh = sheets['Table 5']
    cols, codes, names = industry_columns(sh, 'Table 5')
    rows = industry_rows(sh, cols, codes, names, 'Table 5')
    row3 = sh.get(3, {})
    by_code = {v.strip(): c for c, v in row3.items()}
    fd_cols = []
    for key, qcode, label in FINAL_DEMAND:
        if qcode not in by_code:
            raise ValueError('Table 5: column %s not found in row 3' % qcode)
        c = by_code[qcode]
        hdr = ' '.join((sh.get(2, {}).get(c) or '').split()).lower()
        want = label.lower().split()[0]
        if want not in hdr:
            raise ValueError('Table 5: column %s header %r does not look like %s' % (qcode, hdr, label))
        fd_cols.append(c)
    for qcode, want in (('T4', 'total industry uses'), ('T5', 'final uses'), ('T6', 'total supply')):
        if qcode not in by_code:
            raise ValueError('Table 5: column %s not found in row 3' % qcode)
        hdr = ' '.join((sh.get(2, {}).get(by_code[qcode]) or '').split()).lower()
        if want not in hdr:
            raise ValueError('Table 5: column %s header %r does not look like %s' % (qcode, hdr, want))
    t4_col, t5_col, t6_col = by_code['T4'], by_code['T5'], by_code['T6']

    flow = [[fnum(sh[rn].get(cols[j]), 'T5[%d][%d]' % (i, j)) for j in range(115)] for i, rn in enumerate(rows)]
    final_demand = [[fnum(sh[rn].get(fd_cols[k]), 'T5 final[%d][%d]' % (i, k)) for k in range(7)] for i, rn in enumerate(rows)]
    total_industry_uses = [fnum(sh[rn].get(t4_col), 'T4[%d]' % i) for i, rn in enumerate(rows)]
    total_final_uses = [fnum(sh[rn].get(t5_col), 'T5col[%d]' % i) for i, rn in enumerate(rows)]
    total_supply = [fnum(sh[rn].get(t6_col), 'T6[%d]' % i) for i, rn in enumerate(rows)]

    def row_values(label):
        rn = labelled_row(sh, label)
        return [fnum(sh[rn].get(c), '%s[%d]' % (label, j)) for j, c in enumerate(cols)]

    out = {
        'codes': codes, 'names': names, 'rows': rows,
        'flow': flow, 'final_demand': final_demand,
        'total_industry_uses': total_industry_uses, 'total_final_uses': total_final_uses, 'total_supply': total_supply,
        'T1': row_values('Total Intermediate Use'),
        'P1': row_values('Compensation of employees'),
        'P2': row_values('Gross operating surplus mixed income'),
        'P3': row_values('Taxes less subsidies on products'),
        'P4': row_values('Other taxes less subsidies on production'),
        'P5': row_values('Complementary imports'),
        'P6': row_values('Competing imports'),
        'output': row_values('Australian Production'),
        'value_added': row_values('Value Added'),
        'gdp_row': labelled_row(sh, 'Gross Domestic Product'),
    }
    # Total row for total final uses and total supply (column totals, row 'Australian Production' is the output row)
    out['final_uses_total_row'] = fnum(sh[out['rows'][-1]].get(t5_col)) if False else None
    return out


def parse_coefficients(sheets, sheet_name, t5):
    sh = sheets[sheet_name]
    cols, codes, names = industry_columns(sh, sheet_name)
    if codes != t5['codes'] or names != t5['names']:
        raise ValueError('%s: industry columns differ from Table 5' % sheet_name)
    rows = industry_rows(sh, cols, codes, names, sheet_name)
    m = [[fnum(sh[rn].get(cols[j]), '%s[%d][%d]' % (sheet_name, i, j)) for j in range(115)] for i, rn in enumerate(rows)]
    t1_row = find_row(sh, 'Total Intermediate Use')
    t1 = [fnum(sh[t1_row].get(c), '%s T1[%d]' % (sheet_name, j)) for j, c in enumerate(cols)] if t1_row is not None else None
    return {'matrix': m, 'T1': t1}


def parse_table20(sheets, t5):
    sh = sheets['Table 20']
    header = sh.get(2, {})
    colmap = {}
    for c, v in header.items():
        vv = v.strip().lower()
        if vv == 'full-time':
            colmap['full_time'] = c
        elif vv == 'part-time':
            colmap['part_time'] = c
        elif vv.startswith('full-time equivalent'):
            colmap['fte'] = c
    if set(colmap) != {'full_time', 'part_time', 'fte'}:
        raise ValueError('Table 20: header columns not as expected: %r' % header)
    rows = []
    for rn in sorted(sh):
        a = (sh[rn].get('A') or '').strip()
        if re.fullmatch(r'\d{4}', a) and sh[rn].get('B'):
            rows.append(rn)
    if len(rows) != 115:
        raise ValueError('Table 20: expected 115 industry rows, found %d' % len(rows))
    codes = [(sh[rn].get('A') or '').strip() for rn in rows]
    if codes != t5['codes']:
        raise ValueError('Table 20: industry codes differ from Table 5')
    names = [' '.join((sh[rn].get('B') or '').split()) for rn in rows]
    if names != [' '.join(n.split()) for n in t5['names']]:
        raise ValueError('Table 20: industry names differ from Table 5')
    ft = [fnum(sh[rn].get(colmap['full_time']), 'T20 ft[%d]' % i) for i, rn in enumerate(rows)]
    pt = [fnum(sh[rn].get(colmap['part_time']), 'T20 pt[%d]' % i) for i, rn in enumerate(rows)]
    fte = [fnum(sh[rn].get(colmap['fte']), 'T20 fte[%d]' % i) for i, rn in enumerate(rows)]
    return {'full_time': ft, 'part_time': pt, 'fte': fte, 'rows': rows}


def parse_concordance(sheets, t5):
    sh = sheets['IOIG(2022) to ANZSIC06']
    hdr_row = None
    for rn in sorted(sh):
        c = sh[rn]
        if (c.get('A') or '').strip() == 'IOIG' and (c.get('C') or '').strip() == 'ANZSIC Code':
            hdr_row = rn
            break
    if hdr_row is None:
        raise ValueError('concordance: header row not found')
    header_note = ' '.join((sh.get(hdr_row - 1, {}).get('A') or '').split())
    cur_code = cur_name = None
    pairs = []
    for rn in sorted(sh):
        if rn <= hdr_row:
            continue
        c = sh[rn]
        a = (c.get('A') or '').strip()
        b = ' '.join((c.get('B') or '').split())
        cc = (c.get('C') or '').strip()
        dd = ' '.join((c.get('D') or '').split())
        if a and b:
            cur_code, cur_name = a.zfill(4), b
        if cc and dd:
            if cur_code is None:
                raise ValueError('concordance: ANZSIC row before any IOIG row (row %d)' % rn)
            pairs.append({'ioig_raw': cur_code, 'ioig_raw_name': cur_name, 'anzsic_code': cc, 'anzsic_name': dd})
    if not pairs:
        raise ValueError('concordance: no rows parsed')
    # Map to the published 115 IOIGs (1203 and 1204 are combined into 1205).
    by_ioig = {}
    for p in pairs:
        ioig = CONCORDANCE_MERGE.get(p['ioig_raw'], p['ioig_raw'])
        by_ioig.setdefault(ioig, []).append({'code': p['anzsic_code'], 'name': p['anzsic_name']})
    merged_sources = sorted(set(p['ioig_raw'] for p in pairs if p['ioig_raw'] in CONCORDANCE_MERGE))
    out = {}
    for idx, code in enumerate(t5['codes']):
        classes = by_ioig.get(code)
        if not classes:
            raise ValueError('concordance: no ANZSIC classes for IOIG %s' % code)
        seen = set()
        uniq = []
        for cl in classes:
            if cl['code'] not in seen:
                seen.add(cl['code'])
                uniq.append(cl)
        out[code] = {'name': t5['names'][idx], 'anzsic_classes': uniq}
    extra = sorted(set(by_ioig) - set(t5['codes']))
    if extra:
        raise ValueError('concordance: IOIGs not in the tables: %r' % extra)
    return out, header_note, merged_sources


# --------------------------------------------------------------------------
# Linear algebra and checks
# --------------------------------------------------------------------------
def invert(mat):
    """Gauss-Jordan inverse with partial pivoting."""
    n = len(mat)
    a = [list(map(float, row)) + [1.0 if i == j else 0.0 for j in range(n)] for i, row in enumerate(mat)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(a[r][c]))
        if abs(a[p][c]) < 1e-12:
            raise ValueError('matrix is singular at column %d' % c)
        if p != c:
            a[c], a[p] = a[p], a[c]
        piv = a[c][c]
        inv_piv = 1.0 / piv
        rowc = a[c]
        for k in range(2 * n):
            rowc[k] *= inv_piv
        for r in range(n):
            if r == c:
                continue
            f = a[r][c]
            if f != 0.0:
                rowr = a[r]
                for k in range(2 * n):
                    rowr[k] -= f * rowc[k]
    return [row[n:] for row in a]


def max_abs_diff(a, b):
    mx = 0.0
    where = None
    for i in range(len(a)):
        for j in range(len(a[i])):
            d = abs(a[i][j] - b[i][j])
            if d > mx:
                mx = d
                where = (i, j)
    return mx, where


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--download-dir', required=True, help='directory holding the ABS XLSX files (created if missing)')
    ap.add_argument('--out', required=True, help='output directory, e.g. data/abs-io/2023-24')
    ap.add_argument('--download', action='store_true', help='download any missing source file (and refresh the manifest)')
    args = ap.parse_args()

    dl = os.path.abspath(args.download_dir)
    out_dir = os.path.abspath(args.out)
    manifest = ensure_downloads(dl, refresh=args.download)

    books = {}
    for s in SOURCES:
        path = os.path.join(dl, s['filename'])
        books[s['key']] = read_xlsx(path)

    t5 = parse_table5(books['table5'])
    t6 = parse_coefficients(books['table6'], 'Table 6', t5)
    t7 = parse_coefficients(books['table7'], 'Table 7', t5)
    t20 = parse_table20(books['table20'], t5)
    concordance, conc_header_note, conc_merged = parse_concordance(books['concordance'], t5)

    codes = t5['codes']
    names = t5['names']
    output = t5['output']
    flow = t5['flow']
    A_pct = t6['matrix']
    L_pct = t7['matrix']
    fte = t20['fte']

    # --- check: output = T1 + P1..P6 and value added = P1 + P2 + P4 -----------------
    def col_sums(rows, n):
        return [sum(rows[i][j] for i in range(n)) for j in range(115)]

    col_sums_output = col_sums([t5['T1'], t5['P1'], t5['P2'], t5['P3'], t5['P4'], t5['P5'], t5['P6']], 7)
    out_check = max(abs(col_sums_output[j] - output[j]) for j in range(115))
    va_check = max(abs(t5['P1'][j] + t5['P2'][j] + t5['P4'][j] - t5['value_added'][j]) for j in range(115))
    t1_check = max(abs(sum(flow[i][j] for i in range(115)) - t5['T1'][j]) for j in range(115))
    fd_check = max(abs(sum(t5['final_demand'][i]) - t5['total_final_uses'][i]) for i in range(115))
    sup_check = max(abs(t5['total_industry_uses'][i] + t5['total_final_uses'][i] - t5['total_supply'][i]) for i in range(115))
    ts_check = max(abs(t5['total_supply'][i] - output[i]) for i in range(115))
    fte_check = max(abs(t20['full_time'][i] + 0.5 * t20['part_time'][i] - fte[i]) for i in range(115))

    # --- check: Table 6 coefficients x total output reproduce Table 5 flows ---------
    implied = [[A_pct[i][j] / 100.0 * output[j] for j in range(115)] for i in range(115)]
    t6_vs_t5_abs, t6_vs_t5_where = max_abs_diff(implied, flow)
    rel = 0.0
    rel_where = None
    for i in range(115):
        for j in range(115):
            if flow[i][j] >= 1.0:  # relative error only where the flow is at least $1m
                d = abs(implied[i][j] - flow[i][j]) / flow[i][j]
                if d > rel:
                    rel = d
                    rel_where = (i, j)
    t6_t1_check = max(abs(sum(A_pct[i][j] for i in range(115)) - t6['T1'][j]) for j in range(115))

    # --- check: inverse of (I - A) equals Table 7 / 100 -----------------------------
    A = [[A_pct[i][j] / 100.0 for j in range(115)] for i in range(115)]
    M = [[(1.0 if i == j else 0.0) - A[i][j] for j in range(115)] for i in range(115)]
    inv = invert(M)
    L_t7 = [[L_pct[i][j] / 100.0 for j in range(115)] for i in range(115)]
    inv_vs_t7_abs, inv_vs_t7_where = max_abs_diff([[inv[i][j] * 100.0 for j in range(115)] for i in range(115)], L_pct)
    inv_vs_t7_rel = 0.0
    inv_vs_t7_rel_where = None
    for i in range(115):
        for j in range(115):
            d = abs(inv[i][j] - L_t7[i][j]) / max(abs(L_t7[i][j]), 1e-12)
            if d > inv_vs_t7_rel:
                inv_vs_t7_rel = d
                inv_vs_t7_rel_where = (i, j)
    # L = I + A L (uses only the published tables)
    resid = 0.0
    resid_where = None
    for i in range(115):
        for j in range(115):
            s = (1.0 if i == j else 0.0) + sum(A[i][k] * L_t7[k][j] for k in range(115))
            d = abs(s - L_t7[i][j])
            if d > resid:
                resid = d
                resid_where = (i, j)
    diag_min = min(L_pct[i][i] for i in range(115))

    # --- derived Type I multipliers (Truvian derivation; ABS publishes none) --------
    output_mult = [sum(L_t7[i][j] for i in range(115)) for j in range(115)]
    emp_coef = [fte[i] * 1000.0 / output[i] for i in range(115)]  # FTE per AUD 1m of output
    emp_mult = [sum(emp_coef[i] * L_t7[i][j] for i in range(115)) for j in range(115)]  # FTE per AUD 1m of final demand

    # --- aliases: colloquial names -> ANZSIC06 class (from the concordance) ---------
    class_to_ioigs = {}
    for ioig, v in concordance.items():
        for cl in v['anzsic_classes']:
            class_to_ioigs.setdefault(cl['code'], []).append(ioig)
    aliases = []
    alias_errors = []
    for spec in ALIASES:
        acl = spec['anzsic']
        if acl not in class_to_ioigs:
            alias_errors.append('ANZSIC class %s (%r) is not in the ABS concordance' % (acl, spec['terms'][0]))
            continue
        if spec['ioig'] not in class_to_ioigs[acl]:
            alias_errors.append('ANZSIC class %s sits in IOIG %s, not %s' % (acl, class_to_ioigs[acl], spec['ioig']))
            continue
        aname = next(cl['name'] for cl in concordance[spec['ioig']]['anzsic_classes'] if cl['code'] == acl)
        aliases.append({
            'terms': spec['terms'],
            'anzsic_code': acl,
            'anzsic_name': aname,
            'ioig_code': spec['ioig'],
            'ioig_name': concordance[spec['ioig']]['name'],
            'note': 'ANZSIC06 class %s %s sits inside IOIG %s %s (ABS IOIG(2022) to ANZSIC06 concordance); the ABS 115-industry tables do not publish it as a separate industry.'
                    % (acl, aname, spec['ioig'], concordance[spec['ioig']]['name']),
        })
    # every alias term must be unique across aliases (first match wins otherwise)
    seen_terms = {}
    for al in aliases:
        al['terms'] = list(dict.fromkeys(al['terms']))
        for term in al['terms']:
            if term in seen_terms:
                alias_errors.append('alias term %r appears in both %s and %s' % (term, seen_terms[term], al['anzsic_code']))
            seen_terms[term] = al['anzsic_code']
    if alias_errors:
        raise SystemExit('alias check failed:\n  ' + '\n  '.join(alias_errors))

    # --- write JSON -----------------------------------------------------------------
    os.makedirs(out_dir, exist_ok=True)

    industries = []
    for i, code in enumerate(codes):
        industries.append({
            'index': i,
            'code': code,
            'name': names[i],
            'australian_production_aud_m': r6(output[i]),
            'total_intermediate_use_aud_m': r6(t5['T1'][i]),
            'compensation_of_employees_aud_m': r6(t5['P1'][i]),
            'gross_operating_surplus_mixed_income_aud_m': r6(t5['P2'][i]),
            'taxes_less_subsidies_on_products_aud_m': r6(t5['P3'][i]),
            'other_taxes_less_subsidies_on_production_aud_m': r6(t5['P4'][i]),
            'complementary_imports_aud_m': r6(t5['P5'][i]),
            'competing_imports_aud_m': r6(t5['P6'][i]),
            'value_added_aud_m': r6(t5['value_added'][i]),
            'final_demand_aud_m': {k: r6(t5['final_demand'][i][n]) for n, (k, _q, _l) in enumerate(FINAL_DEMAND)},
            'total_final_uses_aud_m': r6(t5['total_final_uses'][i]),
            'total_supply_aud_m': r6(t5['total_supply'][i]),
            'employment_thousand': {
                'full_time': r6(t20['full_time'][i]),
                'part_time': r6(t20['part_time'][i]),
                'fte': r6(fte[i]),
            },
        })

    def write(name, obj):
        p = os.path.join(out_dir, name)
        with open(p, 'w', encoding='utf-8') as f:
            json.dump(obj, f, indent=1, ensure_ascii=False)
            f.write('\n')
        return p

    write('industries.json', {
        'release': '2023-24',
        'catalogue_number': '5209.0.55.001',
        'units': {'money': 'AUD million at basic prices', 'employment': "thousand persons ('000); full-time equivalent = full-time + 50% of part-time"},
        'final_demand_components': [{'key': k, 'abs_code': q, 'label': l} for k, q, l in FINAL_DEMAND],
        'industry_count': 115,
        'industries': industries,
    })
    write('table5_intermediate_flows_aud_m.json', {
        'table': 'ABS Table 5. Industry by industry flow table (direct allocation of imports), 2023-24',
        'unit': 'AUD million',
        'row_axis': 'supplying industry i (From Industry)',
        'column_axis': 'using industry j (Use)',
        'cell': 'flow[i][j] = output of industry i used by industry j as an intermediate input',
        'codes': codes,
        'names': names,
        'values': [[r6(v) for v in row] for row in flow],
    })
    write('table6_direct_requirements_pct.json', {
        'table': 'ABS Table 6. Direct requirement coefficients (direct allocation of imports), 2023-24',
        'unit': 'dollars of output of row industry i directly required per $100 of output of column industry j (i.e. percent of output; divide by 100 for dollars per dollar)',
        'row_axis': 'supplying industry i',
        'column_axis': 'using industry j',
        'codes': codes,
        'names': names,
        'values': [[r6(v) for v in row] for row in A_pct],
    })
    write('table7_total_requirements_pct.json', {
        'table': 'ABS Table 7. Total requirement coefficients (direct allocation of imports), 2023-24',
        'unit': 'dollars of output of row industry i required directly and indirectly per $100 of output of column industry j (Leontief inverse x 100; divide by 100 for dollars per dollar)',
        'row_axis': 'supplying industry i',
        'column_axis': 'industry j whose output rises by $100',
        'codes': codes,
        'names': names,
        'values': [[r6(v) for v in row] for row in L_pct],
    })
    write('ioig_anzsic_concordance.json', {
        'source': 'ABS Industry and Product Concordance Tables 2023-24, sheet "IOIG(2022) to ANZSIC06"',
        'header_note': conc_header_note,
        'notes': [
            'ANZSIC06 class codes and descriptors are copied from the ABS concordance.',
            'The concordance lists IOIGs 1203 (Wine, spirits and other alcoholic beverage manufacturing) and 1204 (Cigarette and tobacco product manufacturing) separately; the published 2023-24 tables combine them into IOIG 1205 (Wine, spirits and tobacco) for confidentiality. Their classes are listed under 1205 here.',
            'ANZSIC06 class 6711 Residential Property Operators appears in two IOIGs: 6700 Imputed rent for owner-occupiers and 6701 Actual rent for housing.',
        ],
        'merged_ioigs': conc_merged,
        'ioigs': {code: {'name': concordance[code]['name'], 'anzsic_classes': concordance[code]['anzsic_classes']} for code in codes},
    })
    write('aliases.json', {
        'note': 'Colloquial industry names mapped to an ANZSIC06 class in the ABS IOIG(2022) to ANZSIC06 concordance and so to the IOIG that holds it. The class codes, class names and the class-to-IOIG mapping are ABS\'s; Truvian chose which everyday terms to list. An alias never invents an IOIG code.',
        'aliases': aliases,
    })

    # --- provenance.json ------------------------------------------------------------
    sources = []
    for s in SOURCES:
        m = manifest[s['key']]
        sources.append({
            'key': s['key'],
            'name': s['name'],
            'url': s['url'],
            'final_url': m.get('final_url', s['url']),
            'http_status': m.get('http_status'),
            'bytes': m['bytes'],
            'sha256': m['sha256'],
            'downloaded_at': m['downloaded_at'],
            'release_date': RELEASE_DATE,
        })
    pages = []
    for p in REFERENCE_PAGES:
        m = manifest[p['key']]
        pages.append({
            'key': p['key'], 'name': p['name'], 'url': p['url'],
            'http_status': m.get('http_status'), 'bytes': m['bytes'], 'sha256': m['sha256'],
            'downloaded_at': m['downloaded_at'],
        })

    def cell(i, j):
        return '%s %s -> %s %s' % (codes[i], names[i], codes[j], names[j])

    validation = {
        'passed': True,
        'table6_x_output_vs_table5_flow': {
            'cells_checked': 115 * 115,
            'max_abs_diff_aud_m': r6(t6_vs_t5_abs),
            'max_abs_diff_at': cell(*t6_vs_t5_where) if t6_vs_t5_where else None,
            'max_rel_diff_where_flow_ge_1m': round(rel, 8),
            'max_rel_diff_at': cell(*rel_where) if rel_where else None,
            'note': 'Table 6 coefficient / 100 x Table 5 Australian Production of the using industry, compared with the Table 5 intermediate flow. Differences are rounding in the published 6-decimal coefficients and whole-dollar output.',
        },
        'leontief_inverse_vs_table7': {
            'method': 'Gauss-Jordan inversion with partial pivoting of (I - A), A = Table 6 / 100, computed in this script',
            'max_abs_diff_percentage_points': r6(inv_vs_t7_abs),
            'max_abs_diff_at': cell(*inv_vs_t7_where) if inv_vs_t7_where else None,
            'max_rel_diff': round(inv_vs_t7_rel, 8),
            'max_rel_diff_at': cell(*inv_vs_t7_rel_where) if inv_vs_t7_rel_where else None,
            'published_table7_at_max_rel_diff_pct': round(L_pct[inv_vs_t7_rel_where[0]][inv_vs_t7_rel_where[1]], 6) if inv_vs_t7_rel_where else None,
            'note': 'Computed (I - A)^-1 x 100 compared with the published Table 7. Differences are rounding in Table 6 and Table 7 (6 decimals); the relative difference is largest where the published cell is tiny.',
        },
        'table7_satisfies_L_equals_I_plus_AL': {
            'max_abs_residual_dollars_per_dollar': round(resid, 9),
            'max_abs_residual_at': cell(*resid_where) if resid_where else None,
        },
        'table5_internal_sums_aud_m': {
            'max_abs_diff_intermediate_rows_vs_T1': r6(t1_check),
            'max_abs_diff_output_vs_T1_plus_P1_to_P6': r6(out_check),
            'max_abs_diff_value_added_vs_P1_P2_P4': r6(va_check),
            'max_abs_diff_final_demand_sum_vs_total_final_uses': r6(fd_check),
            'max_abs_diff_T1_plus_final_uses_vs_total_supply': r6(sup_check),
            'max_abs_diff_total_supply_vs_australian_production': r6(ts_check),
        },
        'table6_T1_row_vs_column_sums_pct': {'max_abs_diff': round(t6_t1_check, 8)},
        'table20_fte_vs_fulltime_plus_half_parttime_thousand': {'max_abs_diff': r6(fte_check)},
        'table7_diagonal_min_pct': round(diag_min, 6),
        'concordance': {
            'ioigs_in_tables': 115,
            'ioigs_with_anzsic_classes': sum(1 for c in codes if concordance[c]['anzsic_classes']),
            'anzsic_classes_total': sum(len(concordance[c]['anzsic_classes']) for c in codes),
            'merged_concordance_ioigs': conc_merged,
        },
        'aliases': {'count': len(aliases), 'terms': sum(len(a['terms']) for a in aliases), 'all_checked_against_concordance': True},
    }
    # Fail loudly if a numerical check is beyond rounding.
    if t6_vs_t5_abs > 0.01 or inv_vs_t7_abs > 0.001 or resid > 1e-6 or out_check > 0.001 or t1_check > 0.01 or fd_check > 0.01 or sup_check > 0.01 or ts_check > 0.001 or fte_check > 0.01:
        validation['passed'] = False
        write('provenance.json', {'validation': validation})
        raise SystemExit('validation failed: %r' % validation)

    provenance = {
        'dataset': 'ABS Australian National Accounts: Input-Output Tables, 2023-24 financial year',
        'catalogue_number': '5209.0.55.001',
        'release_date': RELEASE_DATE,
        'release_datetime': RELEASE_DATETIME,
        'next_release': NEXT_RELEASE,
        'release_page': RELEASE_PAGE,
        'methodology_page': METHOD_PAGE,
        'units': 'AUD million at basic prices; coefficients in dollars per $100 of output; employment in thousand persons',
        'industry_classification': 'IOIG(2022): 115 Input-Output Industry Groups (ANZSIC06 based)',
        'sources': sources,
        'reference_pages': pages,
        'build': {
            'script': 'src/scripts/build_abs_io.py',
            'built_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'python': sys.version.split()[0],
            'stdlib_only': True,
            'outputs': [
                'industries.json',
                'table5_intermediate_flows_aud_m.json',
                'table6_direct_requirements_pct.json',
                'table7_total_requirements_pct.json',
                'ioig_anzsic_concordance.json',
                'aliases.json',
                'provenance.json',
            ],
        },
        'validation': validation,
        'derived': {
            'note': 'The ABS has not published input-output multipliers since the 1998-99 issue and does not plan to compile and reissue them. Every multiplier in the API is a Truvian derivation from the published tables, labelled as such in responses, with the ABS caveats listed below.',
            'type_i_output_multiplier': {
                'formula': 'sum over industries i of Table 7[i][j] / 100 (column sum of the Leontief inverse)',
                'unit': 'dollars of Australian gross output across all industries per $1 of final demand for industry j',
                'min': round(min(output_mult), 4), 'min_industry': codes[output_mult.index(min(output_mult))],
                'max': round(max(output_mult), 4), 'max_industry': codes[output_mult.index(max(output_mult))],
                'mean': round(sum(output_mult) / 115.0, 4),
            },
            'type_i_employment_multiplier': {
                'formula': 'sum over industries i of (Table 20 FTE_i x 1000 / Table 5 Australian Production_i) x Table 7[i][j] / 100',
                'unit': 'FTE (full-time equivalent persons) per AUD 1 million of final demand for industry j, direct plus indirect, Type I',
                'min': round(min(emp_mult), 4), 'min_industry': codes[emp_mult.index(min(emp_mult))],
                'max': round(max(emp_mult), 4), 'max_industry': codes[emp_mult.index(max(emp_mult))],
                'mean': round(sum(emp_mult) / 115.0, 4),
            },
            'direct_employment_coefficient': {
                'formula': 'Table 20 FTE_i x 1000 / Table 5 Australian Production_i',
                'unit': 'FTE per AUD 1 million of industry output',
                'min': round(min(emp_coef), 4), 'min_industry': codes[emp_coef.index(min(emp_coef))],
                'max': round(max(emp_coef), 4), 'max_industry': codes[emp_coef.index(max(emp_coef))],
            },
        },
        'abs_caveats': [
            'ABS methodology, Input-Output multipliers: "The ABS has not published I-O multipliers since the 1998-99 issue and does not plan to compile and reissue this table."',
            'ABS methodology: inherent shortcomings of multipliers for economic impact analysis include lack of supply-side constraints, fixed prices, fixed ratios for intermediate inputs and production, no allowance for purchasers\' marginal responses to change, absence of budget constraints (Type II), and not applicable for small regions; ABS says multipliers are likely to significantly overstate the impacts of projects or events and that CGE models are required to overcome these shortcomings.',
            'ABS methodology: values less than $500,000 are assigned to different industries or products in compilation, so components may not sum exactly to reported totals; very small values may be estimated and their statistical accuracy cannot be verified.',
            'ABS methodology (Confidentiality): data are confidentialised by suppression, perturbation and collapsing categories; IOIGs (and IOPGs) 1203 and 1204 were combined into 1205.',
            'ABS methodology: the 2023-24 tables keep the SNA1968 treatment of transport margins ($46.8b adjustment); the ABS will move to the SNA2008 treatment in the 2024-25 release due March 2027.',
            'ABS release page: 2023-24 I-O tables released 25 March 2026 11:30am AEDT; next release 24 March 2027. The concordance workbook header states a release time of 11.30am (Canberra time) 26 March 2026.',
            'ABS uses the "direct allocation of imports" convention in Tables 5, 6 and 7: imports are allocated directly to using industries and appear as primary inputs, so the industry-by-industry coefficients and the Leontief inverse cover Australian industry output only.',
        ],
    }
    write('provenance.json', provenance)

    print('wrote %s' % out_dir)
    print('  Table 6 x output vs Table 5: max abs diff %.6f $m' % t6_vs_t5_abs)
    print('  inverse(I-A) x 100 vs Table 7: max abs diff %.6f percentage points, max rel %.2e' % (inv_vs_t7_abs, inv_vs_t7_rel))
    print('  output multiplier range %.4f (%s) to %.4f (%s)' % (min(output_mult), codes[output_mult.index(min(output_mult))], max(output_mult), codes[output_mult.index(max(output_mult))]))
    print('  employment multiplier range %.4f to %.4f FTE per $1m' % (min(emp_mult), max(emp_mult)))
    print('  aliases: %d (%d terms)' % (len(aliases), sum(len(a['terms']) for a in aliases)))


# --------------------------------------------------------------------------
# Colloquial aliases. Each one names an ANZSIC06 class code from the ABS
# concordance and the IOIG that the concordance places it in; the build
# checks both against the downloaded concordance and stops on any mismatch.
# --------------------------------------------------------------------------
def A(terms, anzsic, ioig):
    return {'terms': terms, 'anzsic': anzsic, 'ioig': ioig}


ALIASES = [
    # Retail, wholesale and consumer-facing services
    A(['supermarket', 'supermarkets', 'grocery store', 'grocery stores', 'grocery', 'groceries'], '4110', '3901'),
    A(['department store', 'department stores'], '4260', '3901'),
    A(['hardware store', 'hardware stores', 'hardware retailing', 'hardware retailing', 'building supplies retailing', 'timber merchant', 'timber merchants'], '4231', '3901'),
    A(['pharmacy', 'pharmacies', 'chemist', 'chemists', 'chemist shop', 'chemist shops', 'drugstore', 'drugstores'], '4271', '3901'),
    A(['liquor store', 'liquor stores', 'bottle shop', 'bottle shops', 'liquor retailing'], '4123', '3901'),
    A(['online retail', 'online retailing', 'online shopping', 'online store', 'online stores', 'e-commerce', 'ecommerce', 'non-store retailing'], '4310', '3901'),
    A(['petrol station', 'petrol stations', 'service station', 'service stations', 'fuel retailing', 'fuel retailer', 'fuel retailers', 'petrol retailing', 'petrol retailer', 'petrol retailers'], '4000', '3901'),
    A(['car dealer', 'car dealers', 'car retailing', 'car yard', 'car yards', 'motor vehicle retailing'], '3911', '3901'),
    A(['cafe', 'cafes', 'restaurant', 'restaurants', 'coffee shop', 'coffee shops', 'bistro', 'bistros'], '4511', '4501'),
    A(['takeaway', 'takeaways', 'takeaway food', 'fast food', 'fast food outlet', 'fast food outlets', 'food delivery',
       'fish and chip shop', 'fish and chip shops', 'fish and chips', 'chip shop', 'kebab shop', 'pizza shop', 'pizza shops'], '4512', '4501'),
    A(['pub', 'pubs', 'bar', 'bars', 'tavern', 'taverns', 'licensed venue', 'licensed venues'], '4520', '4501'),
    A(['catering', 'caterer', 'caterers', 'event catering'], '4513', '4501'),
    A(['club', 'clubs', 'rsl club', 'rsl clubs', 'licensed club', 'licensed clubs'], '4530', '4501'),
    A(['hotel', 'hotels', 'hotel', 'hotels', 'motel', 'motels', 'accommodation', 'resort', 'resorts', 'caravan park', 'caravan parks', 'holiday park', 'holiday parks'], '4400', '4401'),
    A(['hairdresser', 'hairdressers', 'hairdressing', 'barber', 'barbers', 'beauty salon', 'beauty salons'], '9511', '9501'),
    A(['laundry', 'laundries', 'dry cleaning', 'dry cleaner', 'dry cleaners'], '9531', '9501'),
    A(['funeral', 'funerals', 'funeral home', 'funeral homes', 'funeral services', 'crematorium', 'cemetery', 'cemeteries'], '9520', '9501'),
    A(['mechanic', 'mechanics', 'car repair', 'auto repair', 'automotive repair', 'panel beater', 'panel beaters', 'smash repair', 'smash repairs'], '9412', '9401'),
    A(['appliance repair', 'appliance repair', 'appliance repairs', 'whitegoods repair'], '9421', '9402'),
    # Finance, insurance and property
    A(['bank', 'banks', 'banking', 'retail bank', 'retail banks', 'commercial bank', 'commercial banks'], '6221', '6201'),
    A(['insurance', 'insurer', 'insurers', 'general insurance', 'general insurer', 'general insurers'], '6322', '6301'),
    A(['life insurance', 'life insurer', 'life insurers'], '6310', '6301'),
    A(['health insurance', 'health insurer', 'health insurers'], '6321', '6301'),
    A(['superannuation', 'super fund', 'super funds', 'superannuation fund', 'superannuation funds', 'pension fund', 'pension funds'], '6330', '6301'),
    A(['real estate', 'real estate agent', 'real estate agents', 'property agent', 'property agents', 'property management', 'real estate services'], '6720', '6702'),
    A(['commercial property', 'commercial property operator', 'commercial property operators', 'property investor', 'property investors', 'property operator', 'property operators'], '6712', '6702'),
    # Transport, post and logistics
    A(['post', 'postal', 'post office', 'post offices', 'australia post', 'letter delivery'], '5101', '5101'),
    A(['courier', 'couriers', 'parcel delivery', 'parcel deliveries', 'courier service', 'courier services'], '5102', '5101'),
    A(['airline', 'airlines', 'air travel', 'air transport', 'aviation'], '4900', '4901'),
    A(['airport', 'airports', 'airport operations'], '5220', '5201'),
    A(['port', 'ports', 'port operations', 'container terminal', 'container terminals', 'wharf', 'wharves'], '5212', '5201'),
    A(['stevedore', 'stevedores', 'stevedoring', 'dock worker', 'dock workers', 'wharf labour', 'wharf labourers'], '5211', '5201'),
    A(['freight forwarder', 'freight forwarders', 'freight forwarding'], '5292', '5201'),
    A(['warehouse', 'warehouses', 'warehousing', 'storage service', 'storage services'], '5309', '5201'),
    A(['trucking', 'road freight', 'trucking company', 'trucking companies', 'trucking operator', 'trucking operators'], '4610', '4601'),
    A(['rail freight', 'freight rail', 'freight train', 'freight trains'], '4710', '4701'),
    A(['passenger rail', 'passenger train', 'passenger trains', 'suburban rail', 'commuter rail'], '4720', '4701'),
    A(['bus', 'buses', 'bus service', 'bus services', 'bus operator', 'bus operators', 'tram', 'trams'], '4622', '4601'),
    A(['taxi', 'taxis', 'rideshare', 'ride share', 'ridesharing', 'ride-hailing'], '4623', '4601'),
    A(['shipping', 'shipping line', 'shipping lines', 'sea freight', 'coastal shipping', 'water transport'], '4810', '4801'),
    A(['pipeline', 'pipelines', 'pipeline transport'], '5021', '4801'),
    # Communications, media and IT
    A(['telco', 'telcos', 'telecom', 'telecommunications', 'telephone network', 'phone network'], '5801', '5801'),
    A(['internet service provider', 'internet service providers', 'isp', 'isps', 'web search', 'search engine', 'search engines'], '5910', '5701'),
    A(['data centre', 'data centres', 'data center', 'data centers', 'web hosting', 'cloud hosting', 'cloud provider', 'cloud providers'], '5921', '5701'),
    A(['newspaper', 'newspapers', 'newspaper publishing', 'newspaper publisher', 'newspaper publishers', 'news publisher', 'news publishers'], '5411', '5401'),
    A(['book publishing', 'book publisher', 'book publishers'], '5413', '5401'),
    A(['radio', 'radio station', 'radio stations', 'radio broadcasting', 'radio broadcaster', 'radio broadcasters'], '5610', '5601'),
    A(['television', 'tv', 'television station', 'television stations', 'television broadcasting', 'broadcaster', 'broadcasters', 'free-to-air television'], '5621', '5601'),
    A(['pay tv', 'subscription television', 'cable television', 'streaming television'], '5622', '5601'),
    A(['film production', 'movie production', 'film studio', 'film studios', 'movie studio', 'movie studios', 'television production'], '5511', '5501'),
    A(['cinema', 'cinemas', 'movie theatre', 'movie theatres', 'movie theater', 'movie theaters', 'film exhibition'], '5513', '5501'),
    A(['software', 'software development', 'it services', 'computer services', 'computer systems design', 'software house', 'software houses', 'systems integrator', 'systems integrators', 'it consultancy', 'it consulting'], '7000', '7001'),
    # Health, care, education, safety, government
    A(['hospital', 'hospitals', 'public hospital', 'public hospitals', 'private hospital', 'private hospitals'], '8401', '8401'),
    A(['doctor', 'doctors', 'gp', 'general practice', 'medical centre', 'medical centres', 'medical practice', 'medical practices'], '8511', '8401'),
    A(['dentist', 'dentists', 'dental', 'dental clinic', 'dental clinics'], '8531', '8401'),
    A(['pathology', 'diagnostic imaging', 'radiology', 'medical laboratory', 'medical laboratories'], '8520', '8401'),
    A(['ambulance', 'ambulances', 'paramedic', 'paramedics'], '8591', '8401'),
    A(['aged care', 'nursing home', 'nursing homes', 'aged care home', 'aged care homes', 'residential aged care'], '8601', '8601'),
    A(['childcare', 'child care', 'child care centre', 'child care centres', 'daycare', 'day care', 'early childhood education'], '8710', '8601'),
    A(['primary school', 'primary schools', 'public school', 'public schools'], '8021', '8010'),
    A(['high school', 'high schools', 'secondary school', 'secondary schools'], '8022', '8010'),
    A(['preschool', 'preschools', 'pre-school', 'pre-schools', 'kindergarten', 'kindergartens'], '8010', '8010'),
    A(['university', 'universities', 'higher education', 'tertiary education'], '8102', '8110'),
    A(['tafe', 'vocational education', 'vocational training'], '8101', '8110'),
    A(['police', 'policing', 'police service', 'police services'], '7711', '7701'),
    A(['security guard', 'security guards', 'security firm', 'security firms', 'security services', 'investigation services'], '7712', '7701'),
    A(['fire brigade', 'fire brigades', 'fire service', 'fire services', 'fire and rescue', 'emergency services'], '7713', '7701'),
    A(['prison', 'prisons', 'correctional centre', 'correctional centres', 'gaol', 'jail', 'detention centre'], '7714', '7701'),
    A(['defence', 'defense', 'defence force', 'defence forces', 'military', 'army', 'navy', 'air force'], '7600', '7601'),
    A(['government administration', 'public administration', 'public service', 'federal government', 'commonwealth government', 'central government'], '7510', '7501'),
    A(['state government', 'state governments'], '7520', '7501'),
    A(['local government', 'local council', 'local councils', 'council', 'councils'], '7530', '7501'),
    A(['court', 'courts', 'court services', 'justice', 'legal system', 'tribunal', 'tribunals'], '7540', '7501'),
    # Utilities and construction
    A(['electricity generation', 'power generation', 'power station', 'power stations', 'generator', 'generators', 'electricity generator', 'electricity generators'], '2619', '2601'),
    A(['electricity distribution', 'electricity network', 'electricity networks', 'power network', 'power networks', 'poles and wires', 'electricity distributor', 'electricity distributors'], '2630', '2605'),
    A(['electricity transmission', 'transmission network', 'transmission networks', 'high voltage network', 'high voltage transmission'], '2620', '2605'),
    A(['electricity retailing', 'electricity retailer', 'electricity retailers', 'energy retailer', 'energy retailers', 'electricity market operator'], '2640', '2605'),
    A(['gas supply', 'gas network', 'gas networks', 'gas distributor', 'gas distributors', 'gas pipeline', 'gas pipelines', 'natural gas distribution'], '2700', '2701'),
    A(['water supply', 'water utility', 'water utilities', 'water authority', 'water authorities', 'drinking water'], '2811', '2801'),
    A(['sewerage', 'wastewater', 'waste water', 'sewage', 'sewage treatment'], '2812', '2801'),
    A(['waste collection', 'rubbish collection', 'garbage collection', 'bin collection', 'kerbside collection', 'rubbish removal', 'waste removal'], '2911', '2901'),
    A(['recycling', 'recycler', 'recyclers', 'materials recovery', 'resource recovery', 'recycling facility', 'recycling facilities'], '2922', '2901'),
    A(['waste treatment', 'waste disposal', 'landfill', 'landfills', 'waste facility', 'waste facilities', 'waste management'], '2921', '2901'),
    A(['house building', 'home building', 'home builder', 'home builders', 'house builder', 'house builders', 'residential construction', 'residential builder', 'residential builders', 'new homes'], '3011', '3001'),
    A(['commercial construction', 'office construction', 'non-residential construction', 'commercial builder', 'commercial builders'], '3020', '3002'),
    A(['road construction', 'road building', 'bridge construction', 'road and bridge construction', 'roadworks', 'highway construction'], '3101', '3101'),
    A(['civil engineering', 'civil construction', 'heavy and civil engineering', 'civil contractor', 'civil contractors'], '3109', '3101'),
    A(['plumber', 'plumbers', 'plumbing', 'plumbing services'], '3231', '3201'),
    A(['electrician', 'electricians', 'electrical services', 'electrical contractor', 'electrical contractors'], '3232', '3201'),
    A(['carpenter', 'carpenters', 'carpentry', 'carpentry services'], '3242', '3201'),
    A(['painter', 'painters', 'painting services', 'painting and decorating'], '3244', '3201'),
    # Business services
    A(['accountant', 'accountants', 'accounting', 'accounting firm', 'accounting firms', 'bookkeeper', 'bookkeepers'], '6932', '6901'),
    A(['lawyer', 'lawyers', 'solicitor', 'solicitors', 'legal services', 'law firm', 'law firms', 'legal firm', 'legal firms'], '6931', '6901'),
    A(['architect', 'architects', 'architectural services'], '6921', '6901'),
    A(['engineering consulting', 'engineering consultancy', 'engineering design', 'engineering firm', 'engineering firms'], '6923', '6901'),
    A(['advertising', 'advertiser', 'advertisers', 'advertising agency', 'advertising agencies', 'ad agency', 'ad agencies'], '6940', '6901'),
    A(['market research', 'polling', 'pollster', 'pollsters'], '6950', '6901'),
    A(['vet', 'vets', 'veterinary', 'veterinary services', 'veterinary clinic', 'veterinary clinics', 'veterinarian', 'veterinarians'], '6970', '6901'),
    A(['recruitment', 'recruitment agency', 'recruitment agencies', 'employment agency', 'employment agencies', 'recruiter', 'recruiters'], '7211', '7210'),
    A(['labour hire', 'labor hire', 'labour supply', 'staffing agency', 'staffing agencies', 'contract labour'], '7212', '7210'),
    A(['call centre', 'call centres', 'call center', 'call centers', 'contact centre', 'contact centres'], '7294', '7210'),
    A(['travel agent', 'travel agents', 'travel agency', 'travel agencies', 'tour operator', 'tour operators'], '7220', '7210'),
    A(['debt collection', 'debt collector', 'debt collectors', 'credit reporting', 'credit bureau', 'credit bureaus'], '7293', '7210'),
    A(['cleaner', 'cleaners', 'cleaning', 'cleaning services', 'cleaning contractor', 'cleaning contractors', 'commercial cleaning'], '7311', '7310'),
    A(['pest control', 'exterminator', 'exterminators', 'fumigation'], '7312', '7310'),
    A(['car rental', 'car hire', 'vehicle rental', 'rental car', 'rental cars', 'car sharing'], '6611', '6601'),
    A(['equipment rental', 'equipment hire', 'tool hire', 'machinery hire', 'plant hire'], '6639', '6601'),
    # Mining, manufacturing and utilities
    A(['coal', 'coal mine', 'coal mines', 'coal mining', 'coal miner', 'coal miners'], '600', '0601'),
    A(['oil and gas', 'oil and gas extraction', 'gas extraction', 'oil extraction', 'lng', 'natural gas extraction'], '700', '0701'),
    A(['iron ore', 'iron ore mining', 'iron ore mine', 'iron ore mines'], '801', '0801'),
    A(['gold', 'gold mining', 'gold mine', 'gold mines', 'gold miner', 'gold miners'], '804', '0802'),
    A(['copper', 'copper mining', 'copper mine', 'copper mines'], '803', '0802'),
    A(['mineral exploration', 'mining exploration', 'exploration drilling'], '1012', '1001'),
    A(['petroleum exploration', 'oil exploration', 'gas exploration'], '1011', '1001'),
    A(['meat processing', 'abattoir', 'abattoirs', 'meatworks', 'meat packing', 'meat processor', 'meat processors'], '1111', '1101'),
    A(['seafood processing', 'fish processing', 'fish processor', 'fish processors'], '1120', '1102'),
    A(['dairy processing', 'milk processing', 'milk processor', 'milk processors', 'dairy processor', 'dairy processors'], '1131', '1103'),
    A(['fruit and vegetable processing', 'food canning', 'cannery', 'canneries'], '1140', '1104'),
    A(['flour milling', 'flour mill', 'flour mills', 'grain milling', 'grain mill', 'grain mills', 'malt manufacturing'], '1161', '1106'),
    A(['bakery', 'bakeries', 'bread manufacturing', 'bread manufacturer', 'bread manufacturers'], '1171', '1107'),
    A(['sugar manufacturing', 'sugar mill', 'sugar mills', 'sugar refinery', 'sugar refineries'], '1181', '1108'),
    A(['confectionery', 'confectionery manufacturing', 'chocolate manufacturing', 'chocolate manufacturer'], '1182', '1108'),
    A(['pet food', 'pet food manufacturing', 'stockfeed', 'stockfeed manufacturing', 'animal feed'], '1192', '1109'),
    A(['soft drink', 'soft drinks', 'soft drink manufacturing', 'soft drink manufacturing', 'cordial manufacturing', 'beverage manufacturing'], '1211', '1201'),
    A(['brewery', 'breweries', 'beer manufacturing', 'brewer', 'brewers', 'craft brewery', 'craft breweries'], '1212', '1202'),
    A(['winery', 'wineries', 'wine', 'wine making', 'wine manufacturing', 'wine producer', 'wine producers', 'distillery', 'distilleries', 'spirit manufacturing'], '1214', '1205'),
    A(['tobacco', 'cigarette', 'cigarettes', 'tobacco manufacturing', 'cigarette manufacturing', 'tobacco product manufacturing'], '1220', '1205'),
    A(['oil refining', 'petroleum refining', 'refinery', 'refineries', 'fuel manufacturing', 'fuel refinery', 'fuel refineries'], '1701', '1701'),
    A(['pharmaceutical', 'pharmaceuticals', 'pharmaceutical manufacturing', 'medicine manufacturing', 'drug manufacturing', 'vaccine manufacturing', 'vaccine manufacturer', 'vaccine manufacturers'], '1841', '1801'),
    A(['veterinary pharmaceutical', 'veterinary pharmaceuticals', 'animal medicine manufacturing'], '1842', '1802'),
    A(['chemical manufacturing', 'chemicals', 'basic chemicals', 'industrial chemicals', 'petrochemical', 'petrochemicals'], '1812', '1803'),
    A(['cosmetics', 'cosmetic manufacturing', 'toiletry manufacturing', 'toiletries', 'perfume manufacturing'], '1852', '1804'),
    A(['cleaning products', 'cleaning product manufacturing', 'detergent', 'detergents', 'detergent manufacturing'], '1851', '1804'),
    A(['plastics', 'plastic products', 'plastic manufacturing', 'plastic packaging', 'polymer products'], '1912', '1901'),
    A(['textile manufacturing', 'textile mill', 'textile mills', 'textiles'], '1312', '1301'),
    A(['clothing manufacturing', 'garment manufacturing', 'garment maker', 'garment makers', 'apparel manufacturing'], '1351', '1305'),
    A(['paper manufacturing', 'paper mill', 'paper mills', 'pulp and paper', 'paperboard manufacturing'], '1510', '1501'),
    A(['packaging manufacturing', 'cardboard box manufacturing', 'carton manufacturing', 'corrugated board'], '1521', '1502'),
    A(['printing', 'printer', 'printers', 'print shop', 'print shops', 'printing services'], '1611', '1601'),
    A(['sawmill', 'sawmills', 'log sawmilling', 'timber mill', 'timber mills', 'timber processing'], '1411', '1401'),
    A(['furniture manufacturing', 'furniture maker', 'furniture makers', 'furniture factory', 'furniture factories'], '2511', '2501'),
    A(['steel', 'steel making', 'steelmaking', 'steel mill', 'steel mills', 'iron and steel', 'steel manufacturer', 'steel manufacturers'], '2110', '2101'),
    A(['aluminium', 'aluminum', 'aluminium smelting', 'aluminium smelter', 'aluminium smelters', 'alumina'], '2132', '2102'),
    A(['cement', 'cement manufacturing', 'lime manufacturing', 'cement plant', 'cement plants'], '2031', '2003'),
    A(['brick', 'bricks', 'brick manufacturing', 'brickworks'], '2021', '2002'),
    A(['glass', 'glass manufacturing', 'glass products'], '2010', '2001'),
    A(['car manufacturing', 'car maker', 'car makers', 'motor vehicle manufacturing', 'vehicle manufacturing', 'car manufacturer', 'car manufacturers'], '2311', '2301'),
    A(['shipbuilding', 'shipbuilding and repair', 'shipbuilder', 'shipbuilders', 'shipyard', 'shipyards'], '2391', '2302'),
    A(['aircraft manufacturing', 'aircraft maintenance', 'aircraft repair', 'aircraft manufacturer'], '2394', '2304'),
    A(['rolling stock', 'railway rolling stock', 'train manufacturing', 'train manufacturer'], '2393', '2303'),
    A(['electronics manufacturing', 'electronic equipment manufacturing', 'computer manufacturing', 'computer manufacturer'], '2429', '2401'),
    A(['machinery manufacturing', 'machinery manufacturer', 'machinery manufacturers', 'mining machinery', 'agricultural machinery'], '2469', '2405'),
    # Recreation and other services
    A(['casino', 'casinos', 'casino operation'], '9201', '9201'),
    A(['lottery', 'lotteries', 'lotto', 'powerball', 'lottery operator'], '9202', '9201'),
    A(['gambling', 'betting', 'bookmaker', 'bookmakers', 'wagering', 'poker machines', 'pokies'], '9209', '9201'),
    A(['gym', 'gyms', 'fitness centre', 'fitness centres', 'fitness center', 'fitness centers', 'fitness club', 'fitness clubs'], '9111', '9101'),
    A(['sports club', 'sports clubs', 'football club', 'football clubs', 'cricket club', 'cricket clubs'], '9112', '9101'),
    A(['museum', 'museums', 'art gallery', 'art galleries', 'botanical garden', 'botanical gardens'], '8910', '8901'),
    A(['theatre', 'theatre company', 'theatre companies', 'performing arts', 'live music venue', 'concert venue'], '9001', '8901'),
    A(['zoo', 'zoos', 'zoological gardens'], '8921', '8901'),
    A(['personal services', 'beauty services', 'tattoo studio', 'tattoo studios', 'massage', 'masseur', 'masseurs'], '9539', '9501'),
    # Everyday descriptions of a person's own work (added 28 Dec 2026 for /intel/io/situation).
    # Brand names are mapped to the class of their main Australian activity; they never name a firm's data.
    A(['strawberries', 'strawberry', 'strawberry farm', 'strawberry farms', 'strawberry grower', 'strawberry growers',
       'berries', 'berry farm', 'berry farms', 'berry grower', 'berry growers', 'blueberries', 'raspberries'], '133', '0103'),
    A(['apples', 'apple orchard', 'apple orchards', 'apple grower', 'apple growers', 'orchard', 'orchards', 'orchardist', 'orchardists',
       'pears', 'pear orchard'], '134', '0103'),
    A(['citrus', 'oranges', 'mandarins', 'lemons', 'citrus grower', 'citrus growers', 'citrus orchard'], '136', '0103'),
    A(['stone fruit', 'peaches', 'plums', 'cherries', 'apricots', 'nectarines'], '135', '0103'),
    A(['vegetable farm', 'vegetable farms', 'vegetable grower', 'vegetable growers', 'market garden', 'market gardens',
       'market gardener', 'market gardeners', 'potatoes', 'tomatoes', 'lettuce', 'carrots', 'onions'], '123', '0103'),
    A(['fruit shop', 'fruit shops', 'greengrocer', 'greengrocers', 'fruit and vegetable shop', 'fruit and veg shop',
       'roadside stall', 'roadside stalls', 'roadside stand', 'roadside stands', 'farm gate stall', 'farm gate stand',
       'fruit stall', 'fruit stand', 'produce stall', 'produce stand'], '4122', '3901'),
    A(['truck driver', 'truck drivers', 'truckie', 'truckies', 'haulage', 'haulier', 'hauliers', 'line haul',
       'interstate trucking', 'freight truck', 'freight trucks', 'transport company'], '4610', '4601'),
    A(['fedex', 'dhl', 'startrack', 'aramex', 'sendle', 'toll group',
       'parcel service', 'parcel services', 'parcel courier', 'express post'], '5102', '5101'),
    A(['godaddy', 'web host', 'web hosts', 'website hosting', 'site hosting', 'hosting provider', 'hosting providers',
       'hosting company', 'domain registrar', 'shopify', 'wix', 'squarespace', 'woocommerce', 'bigcommerce',
       'wordpress hosting'], '5921', '5701'),
    A(['nail salon', 'nail salons', 'nail bar', 'nail bars', 'nail technician', 'lash studio', 'brow bar'], '9511', '9501'),
    A(['yoga studio', 'yoga studios', 'yoga teacher', 'yoga classes', 'pilates studio', 'pilates studios', 'dance school',
       'swimming lessons', 'swim school', 'martial arts school', 'personal trainer', 'personal trainers'], '8211', '8210'),
    A(['tutor', 'tutors', 'tutoring', 'tutoring business', 'music teacher', 'music lessons', 'driving instructor',
       'driving school'], '8219', '8210'),
    A(['bike shop repairs', 'bike repair', 'bike repairs', 'bicycle repair', 'bicycle repairs', 'bike mechanic',
       'fix bikes', 'fix bicycles'], '9499', '9402'),
    A(['fishing boat', 'fishing boats', 'fisherman', 'fishermen', 'fisher', 'commercial fishing', 'fishing business',
       'fishing trawler', 'trawler'], '414', '0401'),
    A(['amazon', 'ebay', 'etsy', 'gumtree', 'facebook marketplace', 'online marketplace', 'online marketplaces',
       'internet retailing'], '4310', '3901'),
    A(['xero', 'myob', 'quickbooks', 'accounting software', 'payroll software', 'pos software'], '5420', '5401'),
    A(['delivery driver', 'delivery drivers', 'courier driver', 'courier drivers', 'van driver', 'van drivers',
       'deliver parcels', 'deliver groceries'], '5102', '5101'),
    A(['cattle station', 'cattle stations', 'cattle farm', 'cattle farms', 'cattle farmer', 'cattle farmers', 'beef farm', 'beef farmer'], '142', '0101'),
    A(['sheep station', 'sheep stations', 'sheep farm', 'sheep farmer', 'sheep farmers', 'wool grower', 'wool growers'], '141', '0101'),
    A(['coffee van', 'coffee vans', 'coffee cart', 'coffee truck', 'food truck', 'food trucks', 'food van', 'food vans'], '4512', '4501'),
    A(['solar installer', 'solar installers', 'solar installation', 'solar installations', 'install solar', 'solar panels',
       'solar panel installer'], '3232', '3201'),
    A(['laundromat', 'laundromats', 'laundrette', 'laundry service', 'coin laundry'], '9531', '9501'),
    A(['mortgage broker', 'mortgage brokers', 'finance broker', 'finance brokers', 'loan broker'], '6419', '6401'),
    A(['physiotherapist', 'physiotherapists', 'physio', 'physio clinic', 'chiropractor', 'chiropractors', 'osteopath',
       'podiatrist', 'psychologist', 'psychologists', 'optometrist', 'optometrists'], '8533', '8401'),
    A(['uber', 'uber driver', 'uber drivers', 'rideshare driver', 'didi', 'ola driver'], '4623', '4601'),
    A(['web design', 'web designer', 'web designers', 'web developer', 'web developers', 'website design',
       'website developer', 'build websites', 'app developer', 'app developers'], '7000', '7001'),
    A(['dairy farm', 'dairy farms', 'dairy farmer', 'dairy farmers', 'dairy farming', 'milking'], '160', '0101'),
    A(['cold storage', 'coolstore', 'coolstores', 'cool room hire', 'storage facility', 'storage facilities'], '5309', '5201'),
]


# --------------------------------------------------------------------------
# Offline self-test: parse a tiny synthetic XLSX (2 industries) written here,
# and check the helpers. Run with --selftest; needs no network and no ABS file.
# --------------------------------------------------------------------------
def _write_fixture_xlsx(path):
    """Write a minimal workbook with a Contents sheet and a Table 5 sheet of 2 industries."""
    def esc(t):
        return t.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    shared = ['Use', '0101', '0102', 'Sheep, grains, beef and dairy cattle', 'Poultry and other livestock',
              'From Industry', 'T1', 'Total Intermediate Use', 'Australian Production']
    def cell(ref, v, kind=None):
        if kind == 's':
            return '<c r="%s" t="s"><v>%d</v></c>' % (ref, v)
        if kind == 'str':
            return '<c r="%s" t="inlineStr"><is><t>%s</t></is></c>' % (ref, esc(v))
        return '<c r="%s"><v>%s</v></c>' % (ref, v)
    sheet1 = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
              '<row r="1">' + cell('A1', 'Contents', 'str') + '</row>'
              '<row r="2">' + cell('A2', 'Table 5. Fixture', 'str') + '</row>'
              '</sheetData></worksheet>')
    rows = [
        '<row r="1">' + cell('B1', 0, 's') + cell('C1', 1, 's') + cell('D1', 2, 's') + '</row>',
        '<row r="2">' + cell('B2', 'Table 5. Fixture', 'str') + cell('C2', 3, 's') + cell('D2', 4, 's') + '</row>',
        '<row r="3">' + cell('A3', 5, 's') + cell('C3', 'T1', 'str') + cell('D3', 'T2', 'str') + '</row>',
        '<row r="4">' + cell('A4', '101', 'str') + cell('B4', 3, 's') + cell('C4', '30.5') + cell('D4', '1.25E-2') + '</row>',
        '<row r="5">' + cell('A5', '102', 'str') + cell('B5', 4, 's') + cell('C5', '4.5') + cell('D5', '20') + '</row>',
        '<row r="6">' + cell('A6', 'T1', 'str') + cell('B6', 7, 's') + cell('C6', '35') + cell('D6', '20.0125') + '</row>',
        '<row r="7">' + cell('B7', 8, 's') + cell('C7', '100') + cell('D7', '50') + '</row>',
    ]
    sheet2 = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
              '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
              + ''.join(rows) + '</sheetData></worksheet>')
    ss = ''.join('<si><t>%s</t></si>' % esc(t) for t in shared)
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr('xl/workbook.xml',
                   '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
                   '<sheet name="Contents" sheetId="1" r:id="rId1"/><sheet name="Table 5" sheetId="2" r:id="rId2"/>'
                   '</sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels',
                   '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                   '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
                   '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
                   '</Relationships>')
        z.writestr('xl/sharedStrings.xml',
                   '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="%d" uniqueCount="%d">%s</sst>'
                   % (len(shared), len(shared), ss))
        z.writestr('xl/worksheets/sheet1.xml', sheet1)
        z.writestr('xl/worksheets/sheet2.xml', sheet2)


def selftest():
    import shutil
    import tempfile
    tmp = tempfile.mkdtemp(prefix='abs-io-selftest-')
    try:
        path = os.path.join(tmp, 'fixture.xlsx')
        _write_fixture_xlsx(path)
        books = read_xlsx(path)
        assert sorted(books) == ['Contents', 'Table 5'], sorted(books)
        sh = books['Table 5']
        assert sh[1]['B'] == 'Use' and sh[1]['C'] == '0101' and sh[1]['D'] == '0102', sh[1]
        assert sh[2]['C'] == 'Sheep, grains, beef and dairy cattle', sh[2]
        assert sh[4]['A'] == '101' and abs(fnum(sh[4]['C']) - 30.5) < 1e-12 and abs(fnum(sh[4]['D']) - 0.0125) < 1e-12
        assert sh[6]['B'] == 'Total Intermediate Use' and sh[7]['B'] == 'Australian Production'
        # column helpers
        for i in (0, 2, 25, 26, 116, 126, 702):
            assert col_index(col_letters(i)) == i
        assert col_letters(2) == 'C' and col_letters(116) == 'DM' and col_letters(126) == 'DW'
        # fnum rejects blanks and text
        for bad in (None, '', 'n.p.', 'abc'):
            try:
                fnum(bad)
                raise AssertionError('fnum accepted %r' % (bad,))
            except ValueError:
                pass
        # Gauss-Jordan inverse of a 2x2 matrix, and M x inv = I
        m = [[2.0, 1.0], [1.0, 3.0]]
        inv = invert(m)
        want = [[0.6, -0.2], [-0.2, 0.4]]
        for i in range(2):
            for j in range(2):
                assert abs(inv[i][j] - want[i][j]) < 1e-12, inv
        for i in range(2):
            for j in range(2):
                s = sum(m[i][k] * inv[k][j] for k in range(2))
                assert abs(s - (1.0 if i == j else 0.0)) < 1e-12
        # a singular matrix is refused
        try:
            invert([[1.0, 2.0], [2.0, 4.0]])
            raise AssertionError('singular matrix inverted')
        except ValueError:
            pass
        # Leontief check on the fixture: A from the fixture flows / output
        A = [[30.5 / 100.0, 0.0125 / 50.0], [4.5 / 100.0, 20.0 / 50.0]]
        M = [[(1.0 if i == j else 0.0) - A[i][j] for j in range(2)] for i in range(2)]
        L = invert(M)
        assert L[0][0] > 1.0 and L[1][1] > 1.0 and L[0][1] > 0.0
        # alias/concordance data files, if built, pass their own recorded checks
        print('selftest ok: fixture XLSX parsed, column helpers, fnum, Gauss-Jordan inverse, Leontief inverse')
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    if '--selftest' in sys.argv[1:]:
        selftest()
    else:
        main()
