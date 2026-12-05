/**
 * Read-only: list the jobs an ACP role knows about, or print one job's room.
 *
 *   npx tsx src/jobs.ts [BUYER|TRUVIAN|DEMO_PROVIDER]
 *   npx tsx src/jobs.ts DEMO_PROVIDER 83166        every entry in that job's room
 */
import { createAgent } from './agent.js';
import { chain, type Role } from './config.js';
const role = (process.argv[2] ?? 'BUYER') as Role;
const one = process.argv[3];
const a = await createAgent(role);
await a.start();
await new Promise((r) => setTimeout(r, 5000));
if (one) {
  const s = a.getSession(chain().id, one);
  if (!s) console.log(`job ${one}: not among ${role}'s open jobs`);
  else {
    const job = await s.fetchJob().catch(() => null);
    console.log(JSON.stringify({ jobId: one, status: s.status, roles: s.roles, provider: job?.providerAddress, description: job?.description, expiredAt: job ? new Date(Number(job.expiredAt) * 1000).toISOString() : null }));
    for (const e of s.entries) console.log(JSON.stringify(e.kind === 'message' ? { kind: e.kind, from: e.from, contentType: e.contentType, content: e.content.slice(0, 600) } : { kind: e.kind, event: e.event }));
  }
} else {
  for (const s of a.sessions) console.log(JSON.stringify({ jobId: s.jobId, chainId: s.chainId, status: s.status, roles: s.roles }));
  console.log(`${a.sessions.length} session(s)`);
}
await a.stop();
process.exit(0);
