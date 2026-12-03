// Truvian Case Desk: insurance claims, security alerts and customer disputes, decided on evidence.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c !== null && c !== undefined) n.append(c);
    return n;
  };
  const usd = (v) => (typeof v === 'number' ? `$${v.toFixed(v < 0.1 ? 4 : 2)}` : 'n/a');
  const short = (h) => (h && h.length > 14 ? `${h.slice(0, 8)}…${h.slice(-4)}` : h || '');
  // The colour of each resolution: settled for the claimant or a real threat in green, against in red, open in amber
  const TONE = { PAY: 'ok', OWED: 'ok', GENUINE: 'bad', DENY: 'bad', NOT_OWED: 'bad', FALSE_ALARM: 'ok', REFER: 'mid', INCOMPLETE: 'mid', NEEDS_EVIDENCE: 'mid', NO_RESOLUTION: 'mid' };

  let examples = [];
  function typeValue() { return (document.querySelector('input[name="type"]:checked') || {}).value || 'insurance'; }
  function setType(t) { const r = document.querySelector(`input[name="type"][value="${t}"]`); if (r) r.checked = true; }

  async function loadExamples() {
    try {
      const r = await fetch('./case-examples.json');
      examples = (await r.json()).cases || [];
    } catch { examples = []; }
    const label = { insurance: 'claim', security: 'alert', customer: 'dispute' };
    $('fixtures').replaceChildren(...examples.map((c) => {
      const b = el('button', { type: 'button', class: `preset-btn ${{ PAY: 'preset-safe', DENY: 'preset-block', GENUINE: 'preset-block', FALSE_ALARM: 'preset-safe' }[c.designed] || ''}`, text: `${c.title} (${label[c.type]}) · designed ${c.designed.replace(/_/g, ' ')}` });
      b.addEventListener('click', () => { setType(c.type); $('title').value = c.title; $('document').value = c.document; $('document').focus(); });
      return b;
    }));
  }

  function showError(msg) { const e = $('form-error'); e.textContent = msg; e.hidden = false; }

  function factRow(f) {
    const params = Object.entries(f.params || {}).map(([k, v]) => `${k}=${String(v).length > 48 ? `${String(v).slice(0, 46)}…` : v}`).join(', ');
    const val = (v) => { const t = typeof v === 'string' ? v : JSON.stringify(v); return t.length > 220 ? `${t.slice(0, 218)}…` : t; };
    const answer = f.ok
      ? el('div', {}, Object.entries(f.fields || {}).filter(([, v]) => v !== null && v !== '').slice(0, 10).map(([k, v]) => el('div', { class: 'kv' }, [el('b', { text: `${k}: ` }), val(v)])))
      : el('span', { class: 'detail', text: `no answer: ${f.error || 'failed'}` });
    const who = el('div', {}, [
      el('div', { text: `${f.minerName || f.minerId || '-'}${f.servedRank ? ` (rank ${f.servedRank})` : ''}` }),
      el('div', { class: 'detail', text: `${f.costUsd !== null && f.costUsd !== undefined ? usd(f.costUsd) : '$0'} · ${(f.latencyMs / 1000).toFixed(1)} s${f.round === 2 ? ' · follow-up' : ''}` }),
      f.signal ? el('a', { href: f.signal, target: '_blank', rel: 'noopener', class: 'mono', text: 'signal ↗' }) : null,
    ]);
    return el('tr', {}, [
      el('td', {}, [el('div', { class: 'mono', text: f.intent.replace(/_GENERAL$/, '') }), el('div', { class: 'detail', text: params }), f.why ? el('div', { class: 'why', text: f.why }) : null]),
      el('td', {}, [answer]),
      el('td', {}, [who]),
    ]);
  }

  function render(stored) {
    const m = stored.memo;
    const word = m.recommendation.replace(/_/g, ' ');
    $('decision').className = `decision ${TONE[m.recommendation] || 'mid'}`;
    $('decision').replaceChildren(
      el('div', { class: 'word', text: word }),
      el('div', { class: 'rule', text: `${m.meaning || ''}${m.meaning ? ' · ' : ''}${m.useCase} · decided by ${m.model.model}${m.model.pinnedTo ? ` (served by ${m.model.pinnedTo})` : ''} from the facts below` }),
    );
    $('costline').replaceChildren(
      el('span', {}, ['Telegraph ', el('b', { text: usd(m.cost.telegraphUsd) })]),
      el('span', {}, ['facts bought ', el('b', { text: String(m.facts.length) })]),
      el('span', {}, ['model ', el('b', { text: usd(m.cost.llmUsd) })]),
      el('span', {}, ['time ', el('b', { text: `${Math.round(m.latencyMs / 1000)} s` })]),
      el('span', {}, ['memo ', el('b', { text: stored.id })]),
    );
    const items = [
      ...m.reasons.map((r) => el('li', { text: r })),
      ...m.discrepancies.map((d) => el('li', {}, [el('b', { text: 'Discrepancy: ' }), d])),
      ...m.evidenceNeeded.map((d) => el('li', {}, [el('b', { text: 'Evidence needed: ' }), d])),
      el('li', { class: 'detail', text: m.note }),
    ];
    $('reasons').replaceChildren(...items);
    $('facts').replaceChildren(...(m.facts.length ? m.facts.map(factRow) : [el('tr', {}, [el('td', { colspan: '3', class: 'pending', text: m.plan.error ? `nothing bought: ${m.plan.error}` : 'nothing bought: the case settles itself or names nothing to check' })])]));
    const checks = m.facts.flatMap((f) => f.checks || []);
    $('checks').replaceChildren(...(checks.length ? checks.map((k) => el('tr', {}, [
      el('td', {}, [el('span', { class: `sev ${k.status}`, text: k.status })]),
      el('td', {}, [el('div', { text: k.note }), el('div', { class: 'detail', text: `asserted by ${k.assertedBy}` })]),
    ])) : [el('tr', {}, [el('td', { colspan: '2', class: 'pending', text: 'no checks' })])]));
    renderSig(stored);
  }

  function renderSig(stored) {
    const box = $('sig');
    box.classList.remove('hidden');
    const result = el('span', { class: 'detail' });
    const verifyBtn = el('button', { type: 'button', text: 'Verify signature' });
    verifyBtn.addEventListener('click', async () => {
      result.textContent = 'checking…';
      try {
        const r = await fetch('/api/memo/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo: stored.memo, signature: stored.signature }) });
        const v = await r.json();
        result.textContent = v.signedByThisShield ? `valid: signed by ${v.recoveredSigner}, sha256 ${short(v.sha256)}` : `not this Shield's signature (${v.error || v.recoveredSigner})`;
      } catch (e) { result.textContent = String(e); }
    });
    const dl = el('a', { class: 'btnlike', href: `data:application/json,${encodeURIComponent(JSON.stringify(stored, null, 2))}`, download: `case-${stored.id}.json`, text: 'Download memo (JSON)' });
    const link = el('a', { class: 'btnlike', href: `/case?c=${stored.id}`, text: 'Permalink' });
    box.replaceChildren(
      el('div', { class: 'row' }, [el('span', { class: 'k', text: 'sha256' }), el('span', { class: 'mono', text: stored.sha256 })]),
      el('div', { class: 'row' }, [el('span', { class: 'k', text: 'signer' }), el('span', { class: 'mono', text: stored.signer || 'unsigned' })]),
      el('div', { class: 'actions' }, [verifyBtn, dl, link, result]),
    );
  }

  function pending() {
    $('out').classList.remove('hidden');
    $('decision').className = 'decision';
    $('decision').replaceChildren(el('div', { class: 'word pending', text: 'investigating…' }));
    $('costline').replaceChildren(el('span', { class: 'detail', text: 'Hunyuan is planning the facts, then Telegraph miners answer them: 20 to 90 seconds' }));
    $('reasons').replaceChildren();
    $('facts').replaceChildren(el('tr', {}, [el('td', { colspan: '3', class: 'pending', text: 'planning and buying the facts…' })]));
    $('checks').replaceChildren();
    $('sig').classList.add('hidden');
  }

  async function run(ev) {
    ev.preventDefault();
    $('form-error').hidden = true;
    const body = { type: typeValue(), title: $('title').value.trim(), document: $('document').value.trim() };
    if (body.document.length < 60) { showError('Describe the case in at least 60 characters, with the identifiers to check and the policy or runbook.'); return; }
    pending();
    $('submit-btn').disabled = true;
    try {
      // Past the 5 free runs a day, TruvianPay (pay.js) asks the visitor to sign a payment and sends the run again
      const res = await window.TruvianPay.fetch('/api/case', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, 'This case');
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message || j.error || `http ${res.status}`);
      render(j);
      if (j.payment) window.TruvianPay.showPayment($('costline'), j.payment);
      history.replaceState(null, '', `/case?c=${j.id}`);
      loadRecent();
    } catch (e) {
      showError(String(e.message || e));
      $('decision').replaceChildren(el('div', { class: 'word err', text: 'no decision' }));
      $('costline').replaceChildren();
    } finally {
      $('submit-btn').disabled = false;
    }
  }

  async function loadPermalink(id) {
    try {
      const r = await fetch(`/api/work/${encodeURIComponent(id)}`);
      if (!r.ok) throw new Error('no stored case with that id');
      const stored = await r.json();
      if (stored.memo.kind !== 'case-investigation') throw new Error('that memo is not a case');
      setType(stored.memo.caseType);
      $('title').value = stored.memo.subject.entity;
      $('document').value = stored.memo.document;
      $('out').classList.remove('hidden');
      render(stored);
    } catch (e) { showError(String(e.message || e)); }
  }

  async function loadRecent() {
    try {
      const r = await fetch('/api/works?kind=case-investigation&limit=10');
      const j = await r.json();
      const works = j.works || [];
      $('recent').replaceChildren(...(works.length ? works.map((w) => el('li', {}, [
        el('a', { href: `/case?c=${w.id}`, text: w.decision.replace(/_/g, ' ') }),
        ` · ${w.subject.replace(/ \((insurance|security|customer)\)$/, '')} · ${new Date(w.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      ])) : [el('li', { class: 'pending', text: 'no cases yet' })]));
    } catch { $('recent').replaceChildren(el('li', { class: 'pending', text: 'could not load' })); }
  }

  $('cd-form').addEventListener('submit', run);
  loadExamples();
  loadRecent();
  const c = new URLSearchParams(location.search).get('c');
  if (c && /^[A-Za-z0-9_-]{8}$/.test(c)) loadPermalink(c);
})();
