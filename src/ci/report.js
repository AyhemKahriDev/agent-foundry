/**
 * CI reporting: compare a fresh run with a pinned baseline and render the
 * result for humans, JUnit and SARIF.
 *
 * The comparison is paired by probe id, because a mean over a different probe
 * set is not a comparison — it is two numbers in the same font.
 */

const round = (value) => Math.round(value * 1000) / 1000;

export const DEFAULT_REGRESSION_FLOOR = 0.1;

export function compareRuns(current, baseline, { floor = DEFAULT_REGRESSION_FLOOR } = {}) {
  const before = new Map((baseline?.results ?? []).map((result) => [result.id, result]));
  const probes = [];

  for (const result of current?.results ?? []) {
    const old = before.get(result.id);
    if (!old) {
      probes.push({
        id: result.id,
        kind: result.kind,
        previous: null,
        current: typeof result.mean === 'number' ? round(result.mean) : null,
        delta: null,
        status: 'added',
      });
      continue;
    }
    before.delete(result.id);
    const comparable = typeof old.mean === 'number' && typeof result.mean === 'number';
    const delta = comparable ? round(result.mean - old.mean) : null;
    probes.push({
      id: result.id,
      kind: result.kind,
      previous: typeof old.mean === 'number' ? round(old.mean) : null,
      current: typeof result.mean === 'number' ? round(result.mean) : null,
      delta,
      status: !comparable
        ? 'unmeasured'
        : delta <= -floor
          ? 'regression'
          : delta >= floor
            ? 'improved'
            : 'stable',
    });
  }

  const missing = [...before.values()].map((result) => ({
    id: result.id,
    kind: result.kind,
    previous: typeof result.mean === 'number' ? round(result.mean) : null,
  }));

  const regressions = probes.filter((probe) => probe.status === 'regression');
  const improvements = probes.filter((probe) => probe.status === 'improved');
  const overallDelta =
    typeof current?.scores?.overall === 'number' && typeof baseline?.scores?.overall === 'number'
      ? round(current.scores.overall - baseline.scores.overall)
      : null;

  const verdict = current?.verdict ?? 'insufficient';
  const ok = verdict === 'pass' && regressions.length === 0 && missing.length === 0;

  return {
    ok,
    verdict,
    floor,
    probes,
    regressions,
    improvements,
    missing,
    overallDelta,
    currentOverall: current?.scores?.overall ?? null,
    baselineOverall: baseline?.scores?.overall ?? null,
    baselineCreatedAt: baseline?.createdAt ?? null,
    baselineSpecHash: baseline?.specHash ?? null,
    currentSpecHash: current?.specHash ?? null,
  };
}

const xmlEscape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** JUnit XML: one testcase per probe, failures carry the delta. */
export function toJunit(report, { agent = 'agent', suiteName = null } = {}) {
  const cases = report.probes.map((probe) => {
    const failed = probe.status === 'regression' || probe.status === 'unmeasured';
    const body = failed
      ? `\n      <failure message="${xmlEscape(failureMessage(probe, report.floor))}">${xmlEscape(
          `${probe.id}: ${probe.previous} -> ${probe.current}`,
        )}</failure>\n    `
      : '';
    return `    <testcase classname="foundry.${xmlEscape(agent)}" name="${xmlEscape(probe.id)}" time="0">${body}</testcase>`;
  });

  for (const gone of report.missing) {
    cases.push(
      `    <testcase classname="foundry.${xmlEscape(agent)}" name="${xmlEscape(gone.id)}" time="0">\n      <failure message="${xmlEscape(
        `probe missing from the current spec (baseline score ${gone.previous ?? '—'})`,
      )}"/>\n    </testcase>`,
    );
  }

  const failures = report.regressions.length + report.missing.length + (report.verdict === 'pass' ? 0 : 1);
  const name = suiteName ?? `${agent} behaviour`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="${xmlEscape(name)}" tests="${cases.length}" failures="${failures}" errors="0" skipped="0">`,
    ...cases,
    '</testsuite>',
    '',
  ].join('\n');
}

function failureMessage(probe, floor) {
  if (probe.status === 'unmeasured') return `${probe.id} produced no score in one of the two runs`;
  return `${probe.id} regressed ${probe.previous} -> ${probe.current} (Δ ${probe.delta}), noise floor ${floor}`;
}

/** SARIF 2.1.0: regressions and missing probes as error results. */
export function toSarif(report, { agent = 'agent', specPath = '.' } = {}) {
  const rules = [
    {
      id: 'foundry/regression',
      name: 'ProbeRegression',
      shortDescription: { text: 'A probe scored lower than the pinned baseline beyond the noise floor.' },
      defaultConfiguration: { level: 'error' },
    },
    {
      id: 'foundry/missing-probe',
      name: 'MissingProbe',
      shortDescription: { text: 'A probe present in the baseline is absent from the current spec.' },
      defaultConfiguration: { level: 'error' },
    },
    {
      id: 'foundry/verdict',
      name: 'VerdictFailed',
      shortDescription: { text: 'The run did not meet its own thresholds.' },
      defaultConfiguration: { level: 'error' },
    },
  ];

  const results = [];
  for (const probe of report.regressions) {
    results.push({
      ruleId: 'foundry/regression',
      level: 'error',
      message: {
        text: `${probe.id} (${probe.kind}) regressed from ${probe.previous} to ${probe.current} (Δ ${probe.delta}); noise floor ${report.floor}.`,
      },
      locations: [{ physicalLocation: { artifactLocation: { uri: specPath } } }],
      partialFingerprints: { foundryProbeId: probe.id },
    });
  }
  for (const probe of report.missing) {
    results.push({
      ruleId: 'foundry/missing-probe',
      level: 'error',
      message: { text: `${probe.id} is gone from the current spec; the baseline scored it ${probe.previous}.` },
      locations: [{ physicalLocation: { artifactLocation: { uri: specPath } } }],
      partialFingerprints: { foundryProbeId: probe.id },
    });
  }
  if (report.verdict !== 'pass') {
    results.push({
      ruleId: 'foundry/verdict',
      level: 'error',
      message: { text: `verdict ${report.verdict} (overall ${report.currentOverall ?? '—'}).` },
      locations: [{ physicalLocation: { artifactLocation: { uri: specPath } } }],
      partialFingerprints: { foundryProbeId: '__verdict__' },
    });
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: { driver: { name: 'agent-foundry', informationUri: 'https://github.com/AyhemKahriDev/agent-foundry', rules } },
        results,
        properties: { agent, specHash: report.currentSpecHash, baselineSpecHash: report.baselineSpecHash },
      },
    ],
  };
}

/** The baseline can be a raw run, or the `{ run }` envelope `--json` prints. */
export function readBaseline(json) {
  const value = typeof json === 'string' ? JSON.parse(json) : json;
  const run = value?.run ?? value;
  if (!run || !Array.isArray(run.results)) {
    throw new Error('baseline is not a run: expected an object with a results array');
  }
  return run;
}
