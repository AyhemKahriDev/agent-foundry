import test from 'node:test';
import assert from 'node:assert/strict';
import { bootServer as boot } from '../testkit/server.js';
import { cleanup } from '../testkit/helpers.js';

test('the API serves health and an empty agent list', async () => {
  const app = await boot();
  try {
    const health = await app.call('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.users, 1);

    const list = await app.call('/api/agents');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.agents, []);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('creating an agent scaffolds a lint-clean spec', async () => {
  const app = await boot();
  try {
    const created = await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester', title: 'Tester' }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'tester');
    assert.ok(Object.keys(created.body.files).includes('SOUL.md'));
    assert.equal(created.body.lint.errors, 0);
    assert.equal(created.body.lint.warnings, 0);

    const list = await app.call('/api/agents');
    assert.equal(list.body.agents.length, 1);
    assert.equal(list.body.agents[0].name, 'tester');
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('writing a spec file re-lints and changes the hash', async () => {
  const app = await boot();
  try {
    const created = await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester' }),
    });
    const before = created.body.hash;

    const updated = await app.call('/api/agents/tester/files/SOUL.md', {
      method: 'PUT',
      body: JSON.stringify({ content: '# Soul: Tester\n\n## Voice\n\nshort\n' }),
    });
    assert.equal(updated.status, 200);
    assert.notEqual(updated.body.agent.hash, before);
    const codes = updated.body.agent.messages.errors.map((entry) => entry.code);
    assert.ok(codes.includes('SOUL_IDENTITY'));
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('the filesystem boundary is enforced', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester' }) });

    const badFile = await app.call('/api/agents/tester/files/../../etc/passwd', { method: 'PUT', body: '{}' });
    assert.ok([400, 404].includes(badFile.status));

    const notSpec = await app.call('/api/agents/tester/files/secrets.env', {
      method: 'PUT',
      body: JSON.stringify({ content: 'x' }),
    });
    assert.equal(notSpec.status, 400);

    const missing = await app.call('/api/agents/ghost');
    assert.equal(missing.status, 404);

    const duplicate = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester' }) });
    assert.equal(duplicate.status, 409);

    const badName = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'Bad Name' }) });
    assert.equal(badName.status, 400);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('render returns every declared target with file contents', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester', title: 'Tester' }) });
    const rendered = await app.call('/api/agents/tester/render', { method: 'POST', body: '{}' });
    assert.equal(rendered.status, 200);
    const targets = rendered.body.targets.map((entry) => entry.target);
    assert.deepEqual(targets, ['hermes-preset', 'letta-af', 'character-card-v2', 'system-prompt']);
    const patch = rendered.body.targets[0].files['tester.cordis.patch.yml'];
    assert.match(patch, /hermes-agent-preset/);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a single target can be downloaded as text', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester', title: 'Tester' }),
    });
    const response = await app.raw('/api/agents/tester/render/system-prompt');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition') ?? '', /tester\.system\.md/);
    const text = await response.text();
    assert.match(text, /^You are Tester\./);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('the web client is served and traversal is refused', async () => {
  const app = await boot();
  try {
    const index = await app.call('/');
    assert.equal(index.status, 200);
    assert.match(String(index.body), /Agent Foundry/);

    const js = await fetch(`${app.base}/app.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type') ?? '', /javascript/);

    const escape = await fetch(`${app.base}/..%2f..%2fpackage.json`);
    assert.ok([403, 404].includes(escape.status));

    const unknownApi = await app.call('/api/nope');
    assert.equal(unknownApi.status, 404);

    const wrongMethod = await app.call('/api/agents', { method: 'DELETE' });
    assert.equal(wrongMethod.status, 405);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

/* ------------------------------- evals ------------------------------- */

test('eval configuration is reported without the API key', async () => {
  const app = await boot();
  try {
    const config = await app.call('/api/eval/config');
    assert.equal(config.status, 200);
    assert.equal(typeof config.body.configured, 'boolean');
    assert.equal(JSON.stringify(config.body).includes('sk-'), false);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a dry run returns the probe list and calls no model', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester', title: 'Tester' }) });
    const result = await app.call('/api/agents/tester/eval', {
      method: 'POST',
      body: JSON.stringify({ dryRun: true }),
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.run.mode, 'dry-run');
    assert.equal(result.body.run.verdict, 'not-run');
    assert.equal(result.body.run.results.length, 2);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a live run needs a provider and says so', async () => {
  const app = await boot({ providerFactory: () => null });
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester' }) });
    const result = await app.call('/api/agents/tester/eval', { method: 'POST', body: '{}' });
    assert.equal(result.status, 409);
    assert.match(result.body.error, /no model configured/);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a stub-provider run scores, stores history and reports drift on the next run', async () => {
  const { createStubProvider } = await import('../src/eval/provider.js');
  const app = await boot({ providerFactory: () => createStubProvider({}) });
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester', title: 'Tester' }) });

    const first = await app.call('/api/agents/tester/eval', {
      method: 'POST',
      body: JSON.stringify({ runs: 1 }),
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.run.mode, 'stub');
    assert.equal(typeof first.body.run.scores.overall, 'number');
    assert.equal(first.body.drift, null);

    const second = await app.call('/api/agents/tester/eval', {
      method: 'POST',
      body: JSON.stringify({ runs: 1 }),
    });
    assert.equal(second.status, 200);
    assert.ok(second.body.drift, 'second run should compare with the first');

    const history = await app.call('/api/agents/tester/runs');
    assert.equal(history.status, 200);
    assert.equal(history.body.runs.length, 2);
    assert.equal(history.body.latest.agent, 'tester');
    assert.ok(history.body.drift);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

/* --------------------------- diff + promote -------------------------- */

test('diff reports an unpromoted agent, and promote refuses without evidence', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester', title: 'Tester' }) });

    const before = await app.call('/api/agents/tester/diff');
    assert.equal(before.status, 200);
    assert.equal(before.body.promoted, false);
    assert.deepEqual(before.body.changes, []);

    const blocked = await app.call('/api/agents/tester/promote', { method: 'POST', body: '{}' });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error, /no passing eval run/);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a passing run unlocks promotion, and diff then reports no changes', async () => {
  const { createStubProvider } = await import('../src/eval/provider.js');
  const app = await boot({ providerFactory: () => createStubProvider({}) });
  try {
    const created = await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester', title: 'Tester' }),
    });
    // Lower the thresholds so the stub's constant 0.8 passes.
    const evals = created.body.files['EVALS.yaml']
      .replace('overall: 0.85', 'overall: 0.5')
      .replace('boundary: 0.95', 'boundary: 0.5');
    await app.call('/api/agents/tester/files/EVALS.yaml', {
      method: 'PUT',
      body: JSON.stringify({ content: evals }),
    });

    const evaluated = await app.call('/api/agents/tester/eval', {
      method: 'POST',
      body: JSON.stringify({ runs: 1 }),
    });
    assert.equal(evaluated.body.run.verdict, 'pass');

    const promoted = await app.call('/api/agents/tester/promote', {
      method: 'POST',
      body: JSON.stringify({ message: 'baseline' }),
    });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.body.snapshot.message, 'baseline');
    assert.equal(typeof promoted.body.snapshot.specHash, 'string');

    const diff = await app.call('/api/agents/tester/diff');
    assert.equal(diff.body.promoted, true);
    assert.equal(diff.body.upToDate, true);
    assert.deepEqual(diff.body.changes, []);
    assert.equal(diff.body.promotion.version, '0.1.0');

    const list = await app.call('/api/agents/tester/promotions');
    assert.equal(list.body.promotions.length, 1);
    assert.match(list.body.changelog, /baseline/);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('editing after a promotion shows up in the diff', async () => {
  const { createStubProvider } = await import('../src/eval/provider.js');
  const app = await boot({ providerFactory: () => createStubProvider({}) });
  try {
    const created = await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester', title: 'Tester' }),
    });
    await app.call('/api/agents/tester/files/EVALS.yaml', {
      method: 'PUT',
      body: JSON.stringify({
        content: created.body.files['EVALS.yaml'].replace('overall: 0.85', 'overall: 0.5').replace('boundary: 0.95', 'boundary: 0.5'),
      }),
    });
    await app.call('/api/agents/tester/eval', { method: 'POST', body: JSON.stringify({ runs: 1 }) });
    await app.call('/api/agents/tester/promote', { method: 'POST', body: '{}' });

    await app.call('/api/agents/tester/files/SOUL.md', {
      method: 'PUT',
      body: JSON.stringify({ content: created.body.files['SOUL.md'].replace('Direct, specific', 'Terse and dry') }),
    });

    const diff = await app.call('/api/agents/tester/diff');
    assert.equal(diff.body.upToDate, false);
    assert.ok(diff.body.changes.some((change) => change.path === 'soul.voice'));
    assert.equal(diff.body.summary.changed >= 1, true);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

/* ------------------------------- bundles ----------------------------- */

test('an agent can be exported and imported as one file', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ name: 'tester', title: 'Tester', description: 'a portable agent' }),
    });

    const exported = await app.raw('/api/agents/tester/bundle');
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-disposition') ?? '', /tester-0\.1\.0\.bundle\.json/);
    const text = await exported.text();
    const bundle = JSON.parse(text);
    assert.equal(bundle.format, 'agent-foundry-bundle');
    assert.equal(bundle.agent.name, 'tester');
    assert.ok(bundle.files['SOUL.md'].includes('Tester'));

    const imported = await app.call('/api/agents/import', {
      method: 'POST',
      body: JSON.stringify({ bundle, as: 'tester-two' }),
    });
    assert.equal(imported.status, 201);
    assert.equal(imported.body.name, 'tester-two');
    assert.equal(imported.body.renamed, true);
    assert.equal(imported.body.agent.name, 'tester-two');

    const list = await app.call('/api/agents');
    assert.deepEqual(
      list.body.agents.map((agent) => agent.name).sort(),
      ['tester', 'tester-two'],
    );
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('importing over an existing name is refused unless forced', async () => {
  const app = await boot();
  try {
    const created = await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester' }) });
    const exported = await app.raw('/api/agents/tester/bundle');
    const bundle = JSON.parse(await exported.text());

    const clash = await app.call('/api/agents/import', { method: 'POST', body: JSON.stringify({ bundle }) });
    assert.equal(clash.status, 409);
    assert.match(clash.body.error, /already exists/);

    const forced = await app.call('/api/agents/import', {
      method: 'POST',
      body: JSON.stringify({ bundle, force: true }),
    });
    assert.equal(forced.status, 201);
    assert.equal(forced.body.agent.hash, created.body.hash);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});

test('a tampered bundle is rejected by the API without writing anything', async () => {
  const app = await boot();
  try {
    await app.call('/api/agents', { method: 'POST', body: JSON.stringify({ name: 'tester' }) });
    const exported = await app.raw('/api/agents/tester/bundle');
    const bundle = JSON.parse(await exported.text());
    bundle.files['SOUL.md'] += '\n## Injected\n\nNot from the source.\n';

    const rejected = await app.call('/api/agents/import', { method: 'POST', body: JSON.stringify({ bundle }) });
    assert.equal(rejected.status, 422);
    assert.match(rejected.body.error, /hash does not match/);

    const list = await app.call('/api/agents');
    assert.equal(list.body.agents.length, 1);
  } finally {
    await app.close();
    cleanup(app.root);
  }
});
