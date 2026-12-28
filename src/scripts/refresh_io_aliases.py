#!/usr/bin/env python3
"""Rebuild data/abs-io/2023-24/aliases.json from the ALIASES list in build_abs_io.py,
checked against the concordance already built from the ABS files.

Use this when only the alias list changed and the ABS source files are not needed
(or not reachable). It applies the same checks as build_abs_io.py: every alias names
an ANZSIC06 class in the ABS concordance, that class sits in the IOIG given, and no
term is listed twice. It updates the alias counts in provenance.json and nothing else.

  python3 src/scripts/refresh_io_aliases.py [--out data/abs-io/2023-24]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from build_abs_io import ALIASES  # noqa: E402

out_dir = os.path.abspath(sys.argv[sys.argv.index('--out') + 1] if '--out' in sys.argv else os.path.join(HERE, '..', '..', 'data', 'abs-io', '2023-24'))
conc_doc = json.load(open(os.path.join(out_dir, 'ioig_anzsic_concordance.json'), encoding='utf-8'))
concordance = conc_doc['ioigs']

class_to_ioigs = {}
for ioig, v in concordance.items():
    for cl in v['anzsic_classes']:
        class_to_ioigs.setdefault(cl['code'], []).append(ioig)
aliases, errors = [], []
for spec in ALIASES:
    acl = spec['anzsic']
    if acl not in class_to_ioigs:
        errors.append('ANZSIC class %s (%r) is not in the ABS concordance' % (acl, spec['terms'][0]))
        continue
    if spec['ioig'] not in class_to_ioigs[acl]:
        errors.append('ANZSIC class %s sits in IOIG %s, not %s' % (acl, class_to_ioigs[acl], spec['ioig']))
        continue
    aname = next(cl['name'] for cl in concordance[spec['ioig']]['anzsic_classes'] if cl['code'] == acl)
    aliases.append({
        'terms': list(dict.fromkeys(spec['terms'])),
        'anzsic_code': acl,
        'anzsic_name': aname,
        'ioig_code': spec['ioig'],
        'ioig_name': concordance[spec['ioig']]['name'],
        'note': 'ANZSIC06 class %s %s sits inside IOIG %s %s (ABS IOIG(2022) to ANZSIC06 concordance); the ABS 115-industry tables do not publish it as a separate industry.'
                % (acl, aname, spec['ioig'], concordance[spec['ioig']]['name']),
    })
seen = {}
for al in aliases:
    for term in al['terms']:
        if term in seen:
            errors.append('alias term %r appears in both %s and %s' % (term, seen[term], al['anzsic_code']))
        seen[term] = al['anzsic_code']
if errors:
    raise SystemExit('alias check failed:\n  ' + '\n  '.join(errors))

old = json.load(open(os.path.join(out_dir, 'aliases.json'), encoding='utf-8'))
with open(os.path.join(out_dir, 'aliases.json'), 'w', encoding='utf-8') as f:
    json.dump({'note': old['note'], 'aliases': aliases}, f, indent=1, ensure_ascii=False)
    f.write('\n')
prov_path = os.path.join(out_dir, 'provenance.json')
prov = json.load(open(prov_path, encoding='utf-8'))
prov['validation']['aliases'] = {'count': len(aliases), 'terms': sum(len(a['terms']) for a in aliases), 'all_checked_against_concordance': True}
with open(prov_path, 'w', encoding='utf-8') as f:
    json.dump(prov, f, indent=1, ensure_ascii=False)
    f.write('\n')
print('aliases: %d (%d terms), all checked against the concordance' % (len(aliases), sum(len(a['terms']) for a in aliases)))
