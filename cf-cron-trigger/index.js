// Cloudflare Worker: triggers the "Generate Calendar" GitHub Actions
// workflow on a schedule, since GitHub's own `schedule:` cron trigger is
// best-effort and has been unreliable (runs landing hours late, and at
// least once not firing at all the day after its schedule was changed —
// Dec 2026). Cloudflare's Cron Triggers are a mature, dependable feature;
// this just calls GitHub's workflow_dispatch API instead of relying on
// GitHub's internal scheduler. GITHUB_TOKEN is a fine-grained PAT scoped
// only to Actions read/write on this one repo.

const OWNER = 'davidrsadowsky';
const REPO = 'library-calendar-full';
const WORKFLOW_FILE = 'generate.yml';

async function triggerWorkflow(env) {
  const res = await fetch(
    `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'library-cron-trigger',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ref: 'main' }),
    }
  );
  return { status: res.status, body: await res.text() };
}

export default {
  async scheduled(event, env, ctx) {
    const result = await triggerWorkflow(env);
    console.log(`Triggered workflow_dispatch: HTTP ${result.status}`);
  },

  // Manual HTTP trigger too, for testing without waiting on the cron —
  // gated by a token so this can't be found and abused to spam-trigger
  // the workflow.
  async fetch(request, env) {
    const token = new URL(request.url).searchParams.get('token');
    if (!env.TRIGGER_TOKEN || token !== env.TRIGGER_TOKEN) {
      return new Response('Forbidden', { status: 403 });
    }
    const result = await triggerWorkflow(env);
    return new Response(`Triggered workflow_dispatch: HTTP ${result.status}\n${result.body}`, {
      status: result.status === 204 ? 200 : 500,
    });
  },
};
