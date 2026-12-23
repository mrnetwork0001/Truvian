/**
 * Tests for the industry-consequences capability (src/live/io.ts and the
 * generated data in data/abs-io/2023-24/):
 *
 *   node node_modules/tsx/dist/cli.mjs src/scripts/test-io.ts           (offline checks)
 *   LIVE=1 node node_modules/tsx/dist/cli.mjs src/scripts/test-io.ts    (offline + live: re-fetches the ABS files and compares sha256 with provenance)
 *
 * Offline checks: the Python builder's fixture XLSX self-test; the generated
 * matrices against each other (Table 6 x output = Table 5; L = I + A L);
 * independent recomputation of the Type I multipliers; matching, wording and
 * edge cases of ioIndustry, ioImpact and ioScenarios; a sweep of all 115
 * industries for brief length and stray "undefined"/"NaN".
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LiveInputError, LiveNotFoundError } from '../live/common.js';
import { DEFAULT_SCENARIO_PARAMETERS, ioImpact, ioIndustry, ioIndustryQuery, ioScenarios, matchIndustries, parseDivision } from '../live/io.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = resolve(ROOT, 'data/abs-io/2023-24');
const readJson = (name: string): any => JSON.parse(readFileSync(resolve(DATA, name), 'utf8'));

let failed = 0;
let passed = 0;
const check = (label: string, ok: boolean, detail = ''): void => {
  if (ok) passed++;
  else { failed++; console.log(`FAIL ${label}${detail ? `  ${detail}` : ''}`); }
};
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;
const throws = (fn: () => unknown, cls: new (...args: never[]) => Error): boolean => {
  try { fn(); return false; } catch (e) { return e instanceof cls; }
};
const withoutReadAt = (o: unknown): unknown => {
  const c = JSON.parse(JSON.stringify(o)) as Record<string, unknown>;
  delete c.read_at;
  return c;
};

// ---------------------------------------------------------------------------
// 1. The Python builder parses a small fixture XLSX offline
// ---------------------------------------------------------------------------
{
  const r = spawnSync('python3', ['-I', resolve(ROOT, 'src/scripts/build_abs_io.py'), '--selftest'], { encoding: 'utf8' });
  check('python: build_abs_io.py --selftest on a fixture XLSX', r.status === 0 && /selftest ok/.test(r.stdout), (r.stderr || r.stdout || '').slice(0, 200));
}

// ---------------------------------------------------------------------------
// 2. Generated data: shapes, provenance, cross-checks
// ---------------------------------------------------------------------------
const indDoc = readJson('industries.json');
const t5 = readJson('table5_intermediate_flows_aud_m.json');
const t6 = readJson('table6_direct_requirements_pct.json');
const t7 = readJson('table7_total_requirements_pct.json');
const conc = readJson('ioig_anzsic_concordance.json');
const aliases = readJson('aliases.json');
const prov = readJson('provenance.json');

const N = 115;
const codes: string[] = indDoc.industries.map((x: any) => x.code);
const names: string[] = indDoc.industries.map((x: any) => x.name);
const output: number[] = indDoc.industries.map((x: any) => x.australian_production_aud_m);
const fte: number[] = indDoc.industries.map((x: any) => x.employment_thousand.fte);

check('data: 115 industries with 4-digit codes', indDoc.industries.length === N && codes.every((c) => /^\d{4}$/.test(c)) && new Set(codes).size === N);
check('data: matrices are 115 x 115 with matching codes', [t5, t6, t7].every((m) => m.values.length === N && m.values.every((r: number[]) => r.length === N) && JSON.stringify(m.codes) === JSON.stringify(codes)));
check('data: provenance validation passed', prov.validation.passed === true);
check('data: provenance sources have url, sha256, download time, release date', prov.sources.length === 5 && prov.sources.every((s: any) => /^https:\/\/www\.abs\.gov\.au\//.test(s.url) && /^[0-9a-f]{64}$/.test(s.sha256) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s.downloaded_at) && s.release_date === '2026-03-25' && s.http_status === 200));
check('data: provenance records the ABS multiplier policy', prov.abs_caveats.some((c: string) => /has not published I-O multipliers since the 1998-99 issue/.test(c)));

{
  // Table 6 coefficient x Australian Production reproduces the Table 5 intermediate flow.
  let maxDiff = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) maxDiff = Math.max(maxDiff, Math.abs((t6.values[i][j] / 100) * output[j]! - t5.values[i][j]));
  check('data: Table 6 x output reproduces Table 5 flows (max diff < $0.01m)', maxDiff < 0.01, `max ${maxDiff}`);
  // L = I + A L, and L >= I on the diagonal.
  const A = (i: number, j: number): number => t6.values[i][j] / 100;
  const L = (i: number, j: number): number => t7.values[i][j] / 100;
  let maxResid = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    let s = i === j ? 1 : 0;
    for (let k = 0; k < N; k++) s += A(i, k) * L(k, j);
    maxResid = Math.max(maxResid, Math.abs(s - L(i, j)));
  }
  check('data: Table 7 satisfies L = I + A L (max residual < 1e-6)', maxResid < 1e-6, `max ${maxResid}`);
  check('data: Table 7 diagonal is at least 100%', Array.from({ length: N }, (_, i) => t7.values[i][i]).every((v: number) => v >= 100));
  // Final demand components add to total final uses; output = intermediate use + primary inputs.
  let fdMax = 0; let outMax = 0;
  for (let i = 0; i < N; i++) {
    const x = indDoc.industries[i];
    const sum = Object.values(x.final_demand_aud_m as Record<string, number>).reduce((s, v) => s + v, 0);
    fdMax = Math.max(fdMax, Math.abs(sum - x.total_final_uses_aud_m));
    outMax = Math.max(outMax, Math.abs(x.total_intermediate_use_aud_m + x.compensation_of_employees_aud_m + x.gross_operating_surplus_mixed_income_aud_m + x.taxes_less_subsidies_on_products_aud_m + x.other_taxes_less_subsidies_on_production_aud_m + x.complementary_imports_aud_m + x.competing_imports_aud_m - x.australian_production_aud_m));
  }
  check('data: final demand components sum to total final uses', fdMax < 0.01, `max ${fdMax}`);
  check('data: intermediate use + primary inputs = Australian production', outMax < 0.01, `max ${outMax}`);
  // Concordance and aliases.
  const classToIoigs = new Map<string, string[]>();
  for (const c of codes) for (const cl of conc.ioigs[c].anzsic_classes) classToIoigs.set(cl.code, [...(classToIoigs.get(cl.code) ?? []), c]);
  check('data: every IOIG has ANZSIC06 classes from the ABS concordance', codes.every((c) => conc.ioigs[c].anzsic_classes.length > 0));
  check('data: concordance 1203/1204 merged into 1205', conc.ioigs['1205'].anzsic_classes.some((x: any) => x.code === '1214') && conc.ioigs['1205'].anzsic_classes.some((x: any) => x.code === '1220'));
  check('data: every alias points at an ANZSIC class the concordance places in its IOIG', aliases.aliases.every((a: any) => (classToIoigs.get(a.anzsic_code) ?? []).includes(a.ioig_code)));
  const sup = aliases.aliases.find((a: any) => a.terms.includes('supermarket'));
  check('data: supermarket alias -> ANZSIC 4110 -> IOIG 3901', !!sup && sup.anzsic_code === '4110' && sup.ioig_code === '3901' && sup.ioig_name === 'Retail trade'.replace('Retail trade', 'Retail trade'));
}

// Independent recomputation of the Type I multipliers from the matrices.
const OUT_MULT = Array.from({ length: N }, (_, j) => Array.from({ length: N }, (_, i) => t7.values[i][j] / 100).reduce((s, v) => s + v, 0));
const EMP_MULT = Array.from({ length: N }, (_, j) => Array.from({ length: N }, (_, i) => ((fte[i]! * 1000) / output[i]!) * (t7.values[i][j] / 100)).reduce((s, v) => s + v, 0));
const idx = (code: string): number => codes.indexOf(code);

// ---------------------------------------------------------------------------
// 3. ioIndustry
// ---------------------------------------------------------------------------
{
  const r = ioIndustry({ q: 'supermarkets' });
  const j = idx('3901');
  check('industry: "supermarkets" resolves to 3901 Retail trade via the ABS concordance', r.matched.code === '3901' && r.matched.match === 'alias' && r.matched.anzsic_class?.code === '4110' && r.matched.anzsic_class.name === 'Supermarket and Grocery Stores');
  check('industry: answer leads with the industry, output and date', r.answer.startsWith('IOIG 3901 Retail trade produced AUD 191,956.0 million of output in 2023-24 and employed 1,107.6 thousand'), r.answer.slice(0, 120));
  check('industry: answer names ANZSIC class 4110 and says the tables do not publish it separately', /ANZSIC06 class 4110/.test(r.answer) && /do not publish it as a separate industry/.test(r.answer));
  check('industry: brief is one sentence of at most 80 characters', r.brief.length <= 80 && !r.brief.includes('…') && /^3901 Retail trade: /.test(r.brief), r.brief);
  check('industry: multipliers are Truvian derivations (not ABS)', /not ABS figures/.test(r.industry.type_i_note) && /since 1998-99/.test(r.industry.type_i_note));
  check('industry: output, employment and final demand match the ABS tables', r.industry.total_output_aud_m === output[j] && r.industry.employment.fte_thousand === fte[j] && r.industry.final_demand_aud_m.total === indDoc.industries[j].total_final_uses_aud_m);
  check('industry: Type I output multiplier recomputes from Table 7', near(r.industry.type_i_output_multiplier, Number(OUT_MULT[j]!.toPrecision(4)), 1e-9), `${r.industry.type_i_output_multiplier} vs ${OUT_MULT[j]}`);
  check('industry: Type I employment multiplier recomputes from Tables 7, 20 and 5', near(r.industry.type_i_employment_multiplier_fte_per_aud_m, Number(EMP_MULT[j]!.toPrecision(4)), 1e-9), `${r.industry.type_i_employment_multiplier_fte_per_aud_m} vs ${EMP_MULT[j]}`);
  check('industry: 10 direct suppliers, sorted by direct requirement coefficient, top = 6901', r.direct_suppliers.length === 10 && r.direct_suppliers[0]!.code === '6901' && r.direct_suppliers.every((s, i, a) => i === 0 || a[i - 1]!.direct_requirement_pct >= s.direct_requirement_pct));
  check('industry: supplier flows are the Table 5 flows and coefficients the Table 6 values', r.direct_suppliers.every((s) => s.flow_aud_m === Math.round(t5.values[idx(s.code)][j] * 100) / 100 && s.direct_requirement_pct === Number(t6.values[idx(s.code)][j].toPrecision(6))));
  check('industry: 10 main customers, sorted by $m flow, top = 3201, self flagged', r.main_customers.length === 10 && r.main_customers[0]!.code === '3201' && r.main_customers.every((c, i, a) => i === 0 || a[i - 1]!.flow_aud_m >= c.flow_aud_m) && r.main_customers.some((c) => c.code === '3901' && c.is_self));
  check('industry: seven final demand components from Table 5', r.final_demand_components.length === 7 && r.final_demand_components[0]!.key === 'households_fce' && near(r.final_demand_components.reduce((s, c) => s + c.value_aud_m, 0), r.total_final_uses_aud_m, 0.05));
  check('industry: ANZSIC classes and everyday names listed', r.anzsic_classes.some((c) => c.code === '4110') && r.common_names.some((c) => c.term === 'supermarkets'));
  check('industry: sources carry url, status and value; release page included', r.sources.length === 6 && r.sources.every((s) => /^https:\/\//.test(s.url) && s.status === 'ok' && s.value.length > 0) && r.sources.some((s) => /release date 2026-03-25/.test(s.value)));
  check('industry: 115 suppliers/customers not needed; method states ABS tables', /Table 5/.test(r.method) && /Table 6/.test(r.method) && /Table 7/.test(r.method) && /Table 20/.test(r.method));
  // Same query twice: identical apart from read_at.
  check('industry: deterministic for identical input', JSON.stringify(withoutReadAt(ioIndustry({ q: 'supermarkets' }))) === JSON.stringify(withoutReadAt(r)));
  // Other entry forms.
  const byCode = ioIndustry({ q: '3901' });
  check('industry: IOIG code 3901', byCode.matched.match === 'code' && byCode.matched.code === '3901' && byCode.brief === r.brief);
  check('industry: 3-digit code 101 -> 0101', ioIndustry({ q: '101' }).matched.code === '0101');
  check('industry: code prefix 39 -> 3901', ioIndustry({ q: '39' }).matched.code === '3901');
  check('industry: exact IOIG name', ioIndustry({ q: 'Retail trade' }).matched.match === 'name' && ioIndustry({ q: 'retail trade' }).matched.code === '3901');
  const byClass = ioIndustry({ q: 'Supermarket and Grocery Stores' });
  check('industry: ANZSIC class descriptor resolves to its IOIG', byClass.matched.match === 'anzsic_class' && byClass.matched.code === '3901' && byClass.matched.via === '4110 Supermarket and Grocery Stores');
  check('industry: everyday name "banks" -> 6201 Finance via ANZSIC 6221 Banking', ioIndustry({ q: 'banks' }).matched.code === '6201' && ioIndustry({ q: 'banks' }).matched.anzsic_class?.code === '6221');
  check('industry: "Australia Post" -> 5101 postal and courier', ioIndustry({ q: 'Australia Post' }).matched.code === '5101');
  check('industry: "electricity" is ambiguous and lists both IOIGs', ioIndustry({ q: 'electricity' }).matches.slice(0, 2).map((m) => m.code).join(',') === '2601,2605');
  check('industry: string input accepted', ioIndustry('banks').matched.code === '6201');
  check('industry: unknown company name -> LiveNotFoundError (404)', throws(() => ioIndustry({ q: 'woolworths' }), LiveNotFoundError));
  check('industry: unknown 4-digit code -> LiveNotFoundError naming the range', throws(() => ioIndustry({ q: '9999' }), LiveNotFoundError) && /0101 to 9502/.test((() => { try { ioIndustry({ q: '9999' }); } catch (e) { return (e as Error).message; } return ''; })()));
  check('industry: empty query -> LiveInputError (400)', throws(() => ioIndustry({}), LiveInputError) && throws(() => ioIndustry({ q: '   ' }), LiveInputError));
  check('industry: overlong query -> LiveInputError', throws(() => ioIndustry({ q: 'x'.repeat(130) }), LiveInputError));
  check('industry: 6700 (imputed rent) has zero FTE and is still served', ioIndustry({ q: '6700' }).industry.employment.fte === 0);
  check('industry: 2301 name whitespace collapsed from the ABS cell', ioIndustry({ q: '2301' }).industry.name === 'Motor vehicles and parts; other transport equipment manufacturing');
}

// ---------------------------------------------------------------------------
// 4. ioImpact
// ---------------------------------------------------------------------------
{
  const j = idx('3901');
  const annual = output[j]!;
  const r = ioImpact({ industry: 'supermarkets', loss_aud_m: 180 });
  const A = (i: number, k: number): number => t6.values[i][k] / 100;
  const L = (i: number, k: number): number => t7.values[i][k] / 100;
  const firstRoundTotal = Array.from({ length: N }, (_, i) => A(i, j) * 180).reduce((s, v) => s + v, 0);
  const totalEffect = Array.from({ length: N }, (_, i) => L(i, j) * 180).reduce((s, v) => s + v, 0);
  const directEmp = ((fte[j]! * 1000) / annual) * 180;
  const totalEmp = EMP_MULT[j]! * 180;
  check('impact: 180m in supermarkets resolves to 3901 and leads with the estimate', r.industry.code === '3901' && r.answer.startsWith('A net loss of AUD 180.00 million of sales in Retail trade (IOIG 3901) reduces Australian gross output by an estimated AUD 303.34 million'), r.answer.slice(0, 140));
  check('impact: total = output multiplier x loss; recomputed from Table 7', r.total_output_effect.total_aud_m === 303.34 && near(totalEffect, 303.34, 0.01) && near(180 * OUT_MULT[j]!, 303.34, 0.01), `${totalEffect}`);
  check('impact: upstream beyond direct = total - net loss', r.total_output_effect.upstream_beyond_direct_aud_m === 123.34 && r.total_output_effect.direct_loss_aud_m === 180);
  check('impact: first-round total = sum of Table 6 coefficients x loss', r.first_round.total_aud_m === Math.round(firstRoundTotal * 100) / 100 && near(firstRoundTotal, 66.63, 0.01), `${firstRoundTotal}`);
  check('impact: top suppliers sorted and consistent with first-round effects', r.first_round.top_suppliers.length === 10 && r.first_round.top_suppliers[0]!.code === '6901' && r.first_round.top_suppliers[0]!.first_round_effect_aud_m === Math.round(A(idx('6901'), j) * 180 * 100) / 100 && r.first_round.top_suppliers.every((s, i, a) => i === 0 || a[i - 1]!.first_round_effect_aud_m >= s.first_round_effect_aud_m));
  check('impact: by_industry has all 115 industries, sorted, sums to the total', r.by_industry.length === N && r.by_industry.every((x, i, a) => i === 0 || a[i - 1]!.total_output_effect_aud_m >= x.total_output_effect_aud_m) && near(r.by_industry.reduce((s, x) => s + x.total_output_effect_aud_m, 0), 303.34, 0.7));
  check('impact: target industry is flagged and is the largest total effect', r.by_industry.find((x) => x.code === '3901')!.is_target === true && r.total_output_effect.top_industries[0]!.code === '3901' && r.total_output_effect.top_industries[0]!.total_output_effect_aud_m === Math.round(L(j, j) * 180 * 100) / 100);
  check('impact: employment equivalent from Tables 20 and 5', r.employment_equivalent.total_fte_years === Math.round(totalEmp * 10) / 10 && r.employment_equivalent.direct_fte_years === Math.round(directEmp * 10) / 10 && r.employment_equivalent.indirect_fte_years === Math.round((totalEmp - directEmp) * 10) / 10 && near(r.employment_equivalent.total_fte_years, 1361.0, 0.11), `${totalEmp}`);
  check('impact: brief is one sentence of at most 80 characters', r.brief.length <= 80 && !r.brief.includes('…'), r.brief);
  check('impact: assumptions, limitations, status and "not a forecast" present', r.assumptions.length >= 10 && r.limitations.some((l) => /^Not a forecast/.test(l)) && /not a forecast/.test(r.answer) && r.assumptions.some((a) => /national/i.test(a)) && r.assumptions.some((a) => /fixed technical coefficients/i.test(a)) && r.assumptions.some((a) => /No recovery dynamics/i.test(a)) && r.limitations.some((l) => /regional/i.test(l)));
  check('impact: status_of_numbers separates confirmed, derived, estimates and unknowns', r.status_of_numbers.confirmed_from_abs.length >= 3 && r.status_of_numbers.derived_by_truvian_from_abs.length === 1 && r.status_of_numbers.estimates_from_your_input.length >= 4 && r.status_of_numbers.unknown.length >= 3);
  check('impact: sources are the four ABS tables plus the release page', r.sources.length === 5 && r.sources.every((s) => s.status === 'ok' && /^https:\/\//.test(s.url)));
  check('impact: deterministic for identical input', JSON.stringify(withoutReadAt(ioImpact({ industry: 'supermarkets'.replace('supermarkets', 'supermarkets'), loss_aud_m: 180 }))) === JSON.stringify(withoutReadAt(r)));

  // Recapture.
  const rc = ioImpact({ industry: '3901', loss_aud_m: 180, recapture: 0.3 });
  check('impact: recapture 0.3 leaves 70% net loss and scales every effect', rc.loss.net_output_loss_aud_m === 126 && rc.loss.recaptured_aud_m === 54 && rc.total_output_effect.total_aud_m === Math.round(126 * OUT_MULT[j]! * 100) / 100 && /after recapture of AUD 54.00 million/.test(rc.answer));
  const r1 = ioImpact({ industry: '3901', loss_aud_m: 180, recapture: 1 });
  check('impact: recapture 1 gives zero net loss and zero effects', r1.loss.net_output_loss_aud_m === 0 && r1.total_output_effect.total_aud_m === 0 && r1.by_industry.every((x) => x.total_output_effect_aud_m === 0) && /no modelled upstream effect/.test(r1.answer));

  // Share and days: arithmetic shown.
  const sd = ioImpact({ industry: '3901', share: 0.05, days: 7 });
  const gross = annual * 0.05 * (7 / 365);
  check('impact: share x days arithmetic = annual output x share x days / 365', sd.loss.basis.type === 'share_days' && sd.loss.gross_output_loss_aud_m === Math.round(gross * 100) / 100 && near(gross, 184.07, 0.01) && /AUD 191,956\.00 million x 0\.05 x 7 \/ 365 = AUD 184\.07 million/.test(sd.loss.basis.arithmetic));
  check('impact: share/days answer shows the arithmetic and the estimate', /7-day loss of 5% of Retail trade's 2023-24 output \(AUD 191,956\.00 million x 0\.05 x 7 \/ 365 = AUD 184\.07 million gross\)/.test(sd.answer) && sd.total_output_effect.total_aud_m === Math.round(gross * OUT_MULT[j]! * 100) / 100);
  check('impact: share/days and loss_aud_m agree for the same loss', near(ioImpact({ industry: '3901', loss_aud_m: gross }).total_output_effect.total_aud_m, sd.total_output_effect.total_aud_m, 0.02));

  // GET-style string numbers.
  const str = ioImpact({ industry: '3901', loss_aud_m: '180', recapture: '0.3' });
  check('impact: string numbers from a query string parse like numbers', str.total_output_effect.total_aud_m === rc.total_output_effect.total_aud_m && str.loss.recapture === 0.3);

  // Zero-FTE industry (imputed rent): direct employment 0, indirect positive.
  const z = ioImpact({ industry: '6700', loss_aud_m: 100 });
  check('impact: 6700 imputed rent has 0 direct FTE-years and positive total', z.employment_equivalent.direct_fte_years === 0 && z.employment_equivalent.total_fte_years > 0);

  // Errors.
  check('impact: loss above annual output -> 400', throws(() => ioImpact({ industry: '3901', loss_aud_m: 1e9 }), LiveInputError));
  check('impact: zero loss -> 400', throws(() => ioImpact({ industry: '3901', loss_aud_m: 0 }), LiveInputError));
  check('impact: share without days -> 400', throws(() => ioImpact({ industry: '3901', share: 0.05 }), LiveInputError));
  check('impact: loss and share together -> 400', throws(() => ioImpact({ industry: '3901', loss_aud_m: 5, share: 0.05, days: 7 }), LiveInputError));
  check('impact: neither loss nor share -> 400', throws(() => ioImpact({ industry: '3901' }), LiveInputError));
  check('impact: share x days / 365 above 1 -> 400', throws(() => ioImpact({ industry: '3901', share: 1, days: 400 }), LiveInputError));
  check('impact: recapture outside 0..1 -> 400', throws(() => ioImpact({ industry: '3901', loss_aud_m: 10, recapture: 1.5 }), LiveInputError));
  check('impact: non-numeric loss -> 400', throws(() => ioImpact({ industry: '3901', loss_aud_m: 'abc' }), LiveInputError));
  check('impact: missing industry -> 400', throws(() => ioImpact({ loss_aud_m: 10 }), LiveInputError));
  check('impact: ambiguous name "electricity" -> 400 listing the candidates', throws(() => ioImpact({ industry: 'electricity', loss_aud_m: 10 }), LiveInputError) && /2601 Electricity generation/.test((() => { try { ioImpact({ industry: 'electricity', loss_aud_m: 10 }); } catch (e) { return (e as Error).message; } return ''; })()));
  check('impact: unknown name -> 404', throws(() => ioImpact({ industry: 'woolworths', loss_aud_m: 10 }), LiveNotFoundError));
}

// ---------------------------------------------------------------------------
// 5. ioScenarios
// ---------------------------------------------------------------------------
{
  const j = idx('3901');
  const r = ioScenarios({ industry: 'Retail trade' });
  const [best, base, worst] = r.cases;
  check('scenarios: three cases in order best, baseline, worst with default parameters', r.cases.map((c) => c.case).join(',') === 'best,baseline,worst' && r.cases.every((c) => c.parameters_source === 'default') && JSON.stringify(base!.parameters) === JSON.stringify(DEFAULT_SCENARIO_PARAMETERS.baseline));
  check('scenarios: defaults are 3/2%/50%, 7/5%/0%, 21/10%/0%', JSON.stringify(DEFAULT_SCENARIO_PARAMETERS) === JSON.stringify({ best: { days: 3, share: 0.02, recapture: 0.5 }, baseline: { days: 7, share: 0.05, recapture: 0 }, worst: { days: 21, share: 0.1, recapture: 0 } }));
  check('scenarios: best < baseline < worst in total output effect', best!.total_output_effect_aud_m < base!.total_output_effect_aud_m && base!.total_output_effect_aud_m < worst!.total_output_effect_aud_m && r.ordering.best_le_baseline && r.ordering.baseline_le_worst);
  check('scenarios: baseline equals ioImpact with the same share, days and recapture', base!.total_output_effect_aud_m === ioImpact({ industry: '3901', share: 0.05, days: 7 }).total_output_effect.total_aud_m && base!.total_output_effect_aud_m === 310.19);
  check('scenarios: best and worst numbers recompute from the parameters', best!.net_output_loss_aud_m === Math.round(output[j]! * 0.02 * 3 / 365 * 0.5 * 100) / 100 && worst!.total_output_effect_aud_m === Math.round(output[j]! * 0.1 * 21 / 365 * OUT_MULT[j]! * 100) / 100);
  check('scenarios: each case shows its arithmetic and parameters', r.cases.every((c) => /\d/.test(c.arithmetic) && typeof c.parameters.days === 'number' && c.top_affected_industries.length === 5 && c.top_affected_industries[0]!.code === '3901'));
  check('scenarios: confirmed facts are stated once and identical across cases', r.confirmed_facts.total_output_aud_m === output[j] && r.confirmed_facts.type_i_output_multiplier === Number(OUT_MULT[j]!.toPrecision(4)) && !JSON.stringify(r.cases).includes('confirmed') && /identical in every case/.test(r.answer));
  check('scenarios: defaults documented as illustrative, not predictions', /not predictions/.test(r.default_parameters.note) && /not predictions/.test(r.answer) && /Illustrative assumptions/.test(r.default_parameters.note));
  check('scenarios: brief is one sentence of at most 80 characters', r.brief.length <= 80 && !r.brief.includes('…'), r.brief);
  check('scenarios: answer leads with the baseline estimate', /^For Retail trade \(IOIG 3901\), the baseline case \(7 days, 5% of annual output, 0% recapture\) gives an estimated total Australian output effect of AUD 310\.19 million/.test(r.answer), r.answer.slice(0, 140));
  check('scenarios: sources and limitations present', r.sources.length === 5 && r.limitations.some((l) => /not a probability-weighted forecast/i.test(l)));

  const c1 = ioScenarios({ industry: '3901', days: 14, share: 0.08, recapture: 0.1 });
  check('scenarios: top-level days/share/recapture override the baseline only', c1.cases[1]!.parameters_source === 'caller' && c1.cases[1]!.parameters.days === 14 && c1.cases[0]!.parameters_source === 'default' && c1.cases[2]!.parameters_source === 'default');
  const c2 = ioScenarios({ industry: 'supermarkets', best: { days: 1 }, worst: { days: 60, share: 0.2 } });
  check('scenarios: partial case override keeps the other default parameters', c2.cases[0]!.parameters.days === 1 && c2.cases[0]!.parameters.share === 0.02 && c2.cases[0]!.parameters.recapture === 0.5 && c2.cases[0]!.parameters_source === 'caller' && c2.cases[2]!.parameters.days === 60 && c2.cases[2]!.parameters.recapture === 0);
  const inv = ioScenarios({ industry: '3901', best: { days: 30, share: 0.2 }, worst: { days: 1, share: 0.01 } });
  check('scenarios: caller parameters that invert the order are reported, not hidden', inv.ordering.best_le_baseline === false && inv.ordering.baseline_le_worst === false && /do not give best <= baseline <= worst/.test(inv.ordering.note));
  check('scenarios: unknown field in a case -> 400', throws(() => ioScenarios({ industry: '3901', best: { day: 3 } }), LiveInputError));
  check('scenarios: bad share in a case -> 400', throws(() => ioScenarios({ industry: '3901', worst: { share: 1.5 } }), LiveInputError));
  check('scenarios: unknown industry -> 404', throws(() => ioScenarios({ industry: 'woolworths' }), LiveNotFoundError));
  check('scenarios: deterministic for identical input', JSON.stringify(withoutReadAt(ioScenarios({ industry: 'Retail trade' }))) === JSON.stringify(withoutReadAt(r)));
}

// ---------------------------------------------------------------------------
// 6. Sweep every one of the 115 industries
// ---------------------------------------------------------------------------
{
  let badBrief = 0; let badText = 0; let badOrder = 0; let badMult = 0; let badAnswer = 0;
  for (let j = 0; j < N; j++) {
    const code = codes[j]!;
    const a = ioIndustry({ q: code });
    const b = ioImpact({ industry: code, loss_aud_m: 1 });
    const c = ioScenarios({ industry: code });
    for (const r of [a, b, c]) {
      if (r.brief.length > 80 || r.brief.includes('…')) badBrief++;
      if (/undefined|NaN|\[object/.test(r.answer + r.brief)) badText++;
      if (!/^[A-Z0-9]/.test(r.answer)) badAnswer++;
    }
    if (!(c.ordering.best_le_baseline && c.ordering.baseline_le_worst)) badOrder++;
    if (!near(a.industry.type_i_output_multiplier, Number(OUT_MULT[j]!.toPrecision(4)), 1e-9) || !near(a.industry.type_i_employment_multiplier_fte_per_aud_m, Number(EMP_MULT[j]!.toPrecision(4)), 1e-9)) badMult++;
  }
  check('sweep: all 115 industries give briefs of at most 80 characters', badBrief === 0, `${badBrief} bad`);
  check('sweep: no answer or brief contains undefined, NaN or [object', badText === 0, `${badText} bad`);
  check('sweep: every answer starts with a capital letter or digit', badAnswer === 0, `${badAnswer} bad`);
  check('sweep: default scenarios are ordered for every industry', badOrder === 0, `${badOrder} bad`);
  check('sweep: multipliers match the independent recomputation for every industry', badMult === 0, `${badMult} bad`);
  check('sweep: every industry resolves by its own code', matchIndustries('9502')[0]?.code === '9502' && matchIndustries('0101')[0]?.code === '0101');
}

// ---------------------------------------------------------------------------
// 6b. ANZSIC06 divisions (A to S)
{
  check('division: "G", "Division G", "ANZSIC division g" and "ANZSIC06 G" parse to G', ['G', 'Division G', 'ANZSIC division g', 'ANZSIC06 G'].every((q) => parseDivision(q)?.letter === 'G'));
  check('division: "T", "GG", "Retail" and "3901" are not division letters', ['T', 'GG', 'Retail', '3901'].every((q) => parseDivision(q) === undefined));
  const g = ioIndustryQuery({ q: 'G' }) as any;
  check('division G (one whole IOIG) resolves to 3901 Retail trade', g.industry?.code === '3901' && g.matched?.match === 'anzsic_division', JSON.stringify(g.matched));
  check('division G answer says it is a single IOIG industry', /Division G Retail Trade is a single IOIG industry, 3901 Retail trade/.test(g.answer));
  const c = ioIndustryQuery({ q: 'Division C' }) as any;
  check('division C lists 51 IOIG industries, all whole', c.division?.letter === 'C' && c.industries.length === 51 && c.industries.every((x: any) => x.whole), `${c.industries?.length}`);
  const sumC = c.industries.reduce((t: number, x: any) => t + x.total_output_aud_m, 0);
  check('division C total equals the sum of its whole industries', Math.abs(c.output_of_whole_industries_aud_m - Math.round(sumC * 100) / 100) < 0.01, `${c.output_of_whole_industries_aud_m} vs ${sumC}`);
  check('division C industries are ordered by output, largest first', c.industries.every((x: any, i: number, a: any[]) => i === 0 || a[i - 1].total_output_aud_m >= x.total_output_aud_m));
  check('division C answer points to a 4-digit IOIG code for the spread', /ask again with one 4-digit IOIG code/.test(c.answer) && /for example q=\d{4}$/.test(c.next_step));
  const covered = new Set<string>();
  for (const L of 'ABCDEFGHIJKLMNOPQRS') {
    const r = ioIndustryQuery({ q: L }) as any;
    for (const x of r.industries ?? [{ code: r.industry.code }]) covered.add(x.code);
  }
  check('every one of the 115 IOIG industries falls in some division', covered.size === 115, `${covered.size}`);
  check('ioImpact accepts division G (one IOIG)', ioImpact({ industry: 'G', loss_aud_m: 100 }).industry.code === '3901');
  let err: unknown = null;
  try { ioImpact({ industry: 'C', loss_aud_m: 100 }); } catch (e) { err = e; }
  check('ioImpact rejects division C (51 IOIGs) with a 400 that lists them', err instanceof LiveInputError && /spans 51 IOIG industries/.test((err as Error).message));
  check('ioIndustry (not the route) still answers a plain name unchanged', ioIndustry({ q: 'supermarkets' }).industry.code === '3901');
}

// 7. Live smoke (LIVE=1): the ABS files behind the data are still the ones built from
// ---------------------------------------------------------------------------
if (process.env.LIVE === '1') {
  const sha256 = (buf: ArrayBuffer): string => createHash('sha256').update(Buffer.from(buf)).digest('hex');
  // The five data files are static downloads: their sha256 must still match provenance.
  for (const s of prov.sources as Array<{ key: string; name: string; url: string; sha256: string }>) {
    try {
      const res = await fetch(s.url, { headers: { 'User-Agent': 'Truvian intelligence (+https://truvian.xyz)' }, signal: AbortSignal.timeout(60_000) });
      const body = await res.arrayBuffer();
      const got = sha256(body);
      check(`live: ${s.key} HTTP 200 and unchanged (sha256 matches provenance)`, res.status === 200 && got === s.sha256, `HTTP ${res.status}, sha ${got.slice(0, 12)}${got === s.sha256 ? '' : ` != ${s.sha256.slice(0, 12)} (rebuild with build_abs_io.py --download)`}`);
    } catch (err) {
      check(`live: ${s.key} reachable`, false, err instanceof Error ? err.message : String(err));
    }
  }
  // The release and methodology pages are rendered live (their bytes change), so only their content is checked.
  try {
    const res = await fetch(prov.release_page, { headers: { 'User-Agent': 'Truvian intelligence (+https://truvian.xyz)' }, signal: AbortSignal.timeout(30_000) });
    const html = await res.text();
    check('live: ABS release page still shows the 2023-24 release and 25/03/2026', res.status === 200 && /2023-24 financial year/.test(html) && /25\/03\/2026/.test(html), `HTTP ${res.status}`);
  } catch (err) {
    check('live: ABS release page reachable', false, err instanceof Error ? err.message : String(err));
  }
  try {
    const res = await fetch(prov.methodology_page, { headers: { 'User-Agent': 'Truvian intelligence (+https://truvian.xyz)' }, signal: AbortSignal.timeout(30_000) });
    const html = await res.text();
    check('live: ABS methodology page still states multipliers have not been published since 1998-99', res.status === 200 && /has not published I-O multipliers since the 1998-99 issue/.test(html), `HTTP ${res.status}`);
  } catch (err) {
    check('live: ABS methodology page reachable', false, err instanceof Error ? err.message : String(err));
  }
}

console.log(failed ? `${failed} failed, ${passed} passed` : `all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
