#!/usr/bin/env python3
"""Build data/anzsic/anzsic2006r2_activities.json from the ABS publication
"Australian and New Zealand Standard Industrial Classification (ANZSIC), 2006 (Revision 2.0)",
print view https://www.abs.gov.au/book/export/30329/print.

The ABS website is offline from 23 Dec 2026 to 4 Jan 2027 (its own notice), so the input is the
Internet Archive copy of that page captured on 6 Jan 2026:
  https://web.archive.org/web/20260106150358id_/https://www.abs.gov.au/book/export/30329/print
The output records both URLs and the sha256 of the bytes parsed. Nothing is typed in by hand:
every class code, title, description and primary activity is copied from the publication, and
every class is checked against the ABS IOIG to ANZSIC06 concordance already in data/abs-io/.

  python3 -I src/scripts/build_anzsic_activities.py <path to the downloaded print page>
"""
import hashlib
import html
import json
import os
import re
import sys

ORIGINAL = 'https://www.abs.gov.au/book/export/30329/print'
ARCHIVE = 'https://web.archive.org/web/20260106150358id_/https://www.abs.gov.au/book/export/30329/print'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
MARKERS = {'Class', 'Group', 'Subdivision', 'Division', 'Exclusions/References', 'Primary activities'}


def lines_of(raw):
    t = re.sub(r'<script.*?</script>|<style.*?</style>', '', raw, flags=re.S)
    t = re.sub(r'<[^>]+>', '\n', t)
    t = html.unescape(t)
    t = re.sub('[\u200b\u200c\u200d\ufeff]', '', t)
    out = []
    for l in t.split('\n'):
        l = ' '.join(l.split())
        if not l:
            continue
        if l.lower() == 'primary activities':
            l = 'Primary activities'
        if l.lower() == 'exclusions/references':
            l = 'Exclusions/References'
        out.append(l)
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    path = sys.argv[1]
    data = open(path, 'rb').read()
    sha = hashlib.sha256(data).hexdigest()
    L = lines_of(data.decode('utf-8', errors='replace'))
    classes = {}
    for n, line in enumerate(L):
        if line != 'Class' or n + 3 >= len(L) or not re.fullmatch(r'\d{4}', L[n + 1]):
            continue
        code, title = L[n + 1], L[n + 2]
        desc = L[n + 3] if L[n + 3] not in MARKERS else ''
        acts = []
        k = n + 3
        while k < len(L) and L[k] != 'Primary activities' and not (L[k] == 'Class' and k > n + 3):
            k += 1
        if k < len(L) and L[k] == 'Primary activities':
            k += 1
            while k < len(L):
                cur = L[k]
                nxt = L[k + 1] if k + 1 < len(L) else ''
                if cur in MARKERS or nxt in ('Class', 'Group', 'Subdivision', 'Division'):
                    break
                acts.append(cur)
                k += 1
        if code in classes:  # the same class can be printed twice (contents and body); keep the fuller one
            if len(acts) <= len(classes[code]['primary_activities']):
                continue
        classes[code] = {'code': code, 'title': title, 'description': desc, 'primary_activities': acts}

    conc = json.load(open(os.path.join(ROOT, 'data', 'abs-io', '2023-24', 'ioig_anzsic_concordance.json'), encoding='utf-8'))['ioigs']
    class_to_ioig = {}
    for ioig, v in conc.items():
        for cl in v['anzsic_classes']:
            class_to_ioig.setdefault(cl['code'].zfill(4), []).append(ioig)
    errors, out = [], []
    for code in sorted(classes):
        c = classes[code]
        ioigs = class_to_ioig.get(code)
        if not ioigs:
            errors.append('class %s %s is not in the ABS IOIG concordance' % (code, c['title']))
            continue
        if not c['primary_activities']:
            errors.append('class %s %s has no primary activities' % (code, c['title']))
        c['ioigs'] = sorted(ioigs)
        out.append(c)
    missing = sorted(set(class_to_ioig) - set(classes))
    if missing:
        errors.append('concordance classes not found in the publication: %s' % ', '.join(missing))
    if errors:
        raise SystemExit('check failed:\n  ' + '\n  '.join(errors))
    doc = {
        'source': {
            'name': 'Australian and New Zealand Standard Industrial Classification (ANZSIC), 2006 (Revision 2.0), ABS cat. no. 1292.0',
            'original_url': ORIGINAL,
            'archive_url': ARCHIVE,
            'archived_at': '2026-01-06T15:03:58Z',
            'sha256': sha,
            'bytes': len(data),
            'licence': 'ABS material, Creative Commons Attribution 4.0 International (CC BY 4.0)',
            'note': 'Read from the Internet Archive copy because the ABS website is offline from 23 December 2026 to 4 January 2027 (ABS notice). Class codes, titles, descriptions and primary activities are copied as published; every class is checked against the ABS IOIG(2022) to ANZSIC06 concordance in data/abs-io/2023-24.',
        },
        'class_count': len(out),
        'activity_count': sum(len(c['primary_activities']) for c in out),
        'classes': out,
    }
    dest = os.path.join(ROOT, 'data', 'anzsic', 'anzsic2006r2_activities.json')
    with open(dest, 'w', encoding='utf-8') as f:
        json.dump(doc, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print('classes: %d, primary activities: %d, sha256 %s' % (doc['class_count'], doc['activity_count'], sha))


if __name__ == '__main__':
    main()
