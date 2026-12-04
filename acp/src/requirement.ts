import type { JobSession } from '@virtuals-protocol/acp-node-v2';

/** The buyer's requirement: the first requirement message in the job room. */
export function requirementOf(session: JobSession): Record<string, unknown> | null {
  const m = session.entries.find((e) => e.kind === 'message' && e.contentType === 'requirement');
  if (!m || m.kind !== 'message') return null;
  try {
    const v = JSON.parse(m.content) as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : { text: String(v) };
  } catch {
    return { text: m.content };
  }
}

/** What the provider delivered, parsed; null before delivery. */
export function deliverableOf(session: JobSession): Record<string, any> | null {
  const sub = session.entries.find((e) => e.kind === 'system' && e.event.type === 'job.submitted');
  const raw = sub && sub.kind === 'system' && sub.event.type === 'job.submitted' ? sub.event.deliverable : session.job?.deliverable ?? null;
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as unknown;
    return typeof d === 'object' && d !== null ? (d as Record<string, any>) : { text: String(d) };
  } catch {
    return { text: raw };
  }
}
