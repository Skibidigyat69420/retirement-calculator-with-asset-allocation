import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.js';
import { createInMemoryStore, createStore } from '../src/store.js';
import { FieldCipher } from '../src/fieldEncryption.js';

async function request(app: Awaited<ReturnType<typeof buildApp>>, options: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Record<string, string>;
  payload?: unknown;
}) {
  const response = await app.inject({
    ...options,
    payload: options.payload === undefined ? undefined : JSON.stringify(options.payload),
    headers: options.payload === undefined
      ? options.headers
      : { 'content-type': 'application/json', ...options.headers },
  });
  return { response, body: response.json() as Record<string, any> };
}

test('API persists a client workspace, versions plans, and manages reports', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, {
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      payload: { email: 'adviser@soundthesis.local' },
    });
    assert.equal(login.response.statusCode, 200);
    assert.equal(typeof login.body.token, 'string');

    const headers = {
      authorization: `Bearer ${login.body.token}`,
      'x-organization-id': login.body.memberships[0].organizationId,
    };
    const client = await request(app, {
      method: 'POST',
      url: '/api/v1/clients',
      headers,
      payload: { firstName: 'Aarav', lastName: 'Mehta', email: 'aarav@example.com' },
    });
    assert.equal(client.response.statusCode, 201);
    const clientId = client.body.id as string;

    const starterPlans = await request(app, { method: 'GET', url: `/api/v1/clients/${clientId}/plans`, headers });
    assert.equal(starterPlans.response.statusCode, 200);
    assert.equal(starterPlans.body.data.length, 1);
    assert.equal(starterPlans.body.data[0].name, "Aarav's Master Plan");

    const asset = await request(app, {
      method: 'POST',
      url: `/api/v1/clients/${clientId}/assets`,
      headers,
      payload: { name: 'Equity portfolio', currentValue: 2_500_000, category: 'equity' },
    });
    assert.equal(asset.response.statusCode, 201);

    const profile = await request(app, { method: 'GET', url: `/api/v1/clients/${clientId}/profile`, headers });
    assert.equal(profile.response.statusCode, 200);
    assert.equal(profile.body.assets.length, 1);
    assert.equal(profile.body.netWorth, 2_500_000);

    const plan = await request(app, {
      method: 'POST',
      url: `/api/v1/clients/${clientId}/plans`,
      headers,
      payload: { name: 'Retirement plan' },
    });
    assert.equal(plan.response.statusCode, 201);
    const planId = plan.body.id as string;

    const version = await request(app, {
      method: 'POST',
      url: `/api/v1/plans/${planId}/versions`,
      headers,
      payload: {
        inputSnapshot: {
          currentAge: 35,
          retirementAge: 60,
          lifeExpectancy: 90,
          inflation: 6,
          annualIncome: 1_200_000,
          monthlyLivingExpenses: 40_000,
          sip: { amount: 50_000, equityReturn: 11, debtReturn: 7 },
          swp: { monthlyNeedToday: 40_000, postRetirementReturn: 7, taxRate: 0, startAge: 60, endAge: 90 },
        },
        assumptionsSnapshot: {},
      },
    });
    assert.equal(version.response.statusCode, 201);
    assert.equal(version.body.versionNumber, 1);

    const calculation = await request(app, { method: 'POST', url: `/api/v1/plans/${planId}/calculate`, headers, payload: {} });
    assert.equal(calculation.response.statusCode, 200);
    assert.equal(calculation.body.result.netWorth, 2_500_000);
    assert.equal(calculation.body.result.calculationVersion, 'wealth-engine-v1');
    assert.equal(typeof calculation.body.result.wealthEngine.monteCarlo.successRate, 'number');
    assert.equal(typeof calculation.body.calculationRunId, 'string');

    const latestCalculation = await request(app, { method: 'GET', url: `/api/v1/plans/${planId}/calculations/latest`, headers });
    assert.equal(latestCalculation.response.statusCode, 200);
    assert.equal(latestCalculation.body.id, calculation.body.calculationRunId);
    assert.equal(latestCalculation.body.result.netWorth, 2_500_000);

    const auditEvents = await request(app, { method: 'GET', url: '/api/v1/audit-events?limit=20', headers });
    assert.equal(auditEvents.response.statusCode, 200);
    assert.ok(auditEvents.body.data.some((event: { eventType: string }) => event.eventType === 'client.created'));
    assert.ok(auditEvents.body.data.some((event: { eventType: string }) => event.eventType === 'calculation.completed'));

    const report = await request(app, {
      method: 'POST',
      url: `/api/v1/clients/${clientId}/reports`,
      headers,
      payload: { kind: 'dossier', name: 'Aarav Wealth Dossier' },
    });
    assert.equal(report.response.statusCode, 201);

    const archived = await request(app, { method: 'POST', url: `/api/v1/reports/${report.body.id}/archive`, headers });
    assert.equal(archived.response.statusCode, 200);
    assert.equal(archived.body.status, 'archived');
  } finally {
    await app.close();
  }
});

test('API rejects requests without a valid session', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const result = await request(app, { method: 'GET', url: '/api/v1/clients' });
    assert.equal(result.response.statusCode, 401);
    assert.equal(result.body.error.code, 'UNAUTHORIZED');
  } finally {
    await app.close();
  }
});

test('client risk-profiler links retain a separate completed questionnaire that an adviser can import', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, {
      method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: 'adviser@soundthesis.local' },
    });
    const headers = {
      authorization: `Bearer ${login.body.token}`,
      'x-organization-id': login.body.memberships[0].organizationId,
    };
    const client = await request(app, {
      method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Risk', lastName: 'Client' },
    });
    const adviserStarterAnswers = { 'time-horizon-main': 8, 'time-horizon-retirement': 8 };
    const adviserStarter = await request(app, {
      method: 'PUT', url: `/api/v1/clients/${client.body.id}/risk-profile`, headers, payload: { answers: adviserStarterAnswers },
    });
    assert.equal(adviserStarter.response.statusCode, 200);
    assert.equal(adviserStarter.body.status, 'in_progress');
    const created = await request(app, {
      method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers,
      payload: { recipientName: 'Risk Client', expiresInDays: 30 },
    });
    assert.equal(created.response.statusCode, 201);
    assert.equal(typeof created.body.accessToken, 'string');
    assert.equal(created.body.assessment.status, 'invited');
    assert.equal(created.body.assessment.clientId, undefined);
    const prematureReview = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-profile/reviewed`, headers });
    assert.equal(prematureReview.response.statusCode, 409);
    const shared = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments/${created.body.assessment.id}/shared`, headers });
    assert.equal(shared.response.statusCode, 200);
    assert.ok(shared.body.sentAt);

    const publicAssessment = await request(app, {
      method: 'GET', url: `/api/v1/public/risk-assessments/${created.body.accessToken}`,
    });
    assert.equal(publicAssessment.response.statusCode, 200);
    assert.equal(publicAssessment.body.recipientName, 'Risk Client');
    assert.equal(publicAssessment.body.clientId, undefined);
    assert.deepEqual(publicAssessment.body.answers, adviserStarterAnswers);

    const clientDraftAnswers = { ...adviserStarterAnswers, 'loss-reaction': 6 };
    const savedDraft = await request(app, {
      method: 'PATCH', url: `/api/v1/public/risk-assessments/${created.body.accessToken}/draft`, payload: {
        answers: clientDraftAnswers,
        answerDetails: { 'loss-reaction': { owner: 'client', uncertain: true, note: 'I would like to discuss this.' } },
      },
    });
    assert.equal(savedDraft.response.statusCode, 200);
    assert.deepEqual(savedDraft.body.answers, clientDraftAnswers);
    assert.equal(savedDraft.body.answerDetails['loss-reaction'].note, 'I would like to discuss this.');

    const answers = {
      'time-horizon-main': 8, 'time-horizon-retirement': 8, 'loss-reaction': 6, 'drawdown-tolerance': 5,
      'income-stability': 7, 'net-worth-income': 5, experience: 5, 'understanding-risk': 5,
      'emergency-fund': 8, 'liquidity-needs': 8, 'goal-timing-flexibility': 5, 'past-behavior': 5,
      'regret-reaction': 7, 'portfolio-concentration': 5,
    };
    const submitted = await request(app, {
      method: 'POST', url: `/api/v1/public/risk-assessments/${created.body.accessToken}/submit`, payload: { answers },
    });
    assert.equal(submitted.response.statusCode, 200);
    assert.equal(submitted.body.status, 'completed');
    assert.equal(submitted.body.riskVerdict, 'Growth');
    assert.equal(typeof submitted.body.riskScore, 'number');
    assert.deepEqual(submitted.body.answers, answers);

    const list = await request(app, {
      method: 'GET', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers,
    });
    assert.equal(list.response.statusCode, 200);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].status, 'completed');
    assert.deepEqual(list.body.data[0].answers, answers);

    const register = await request(app, { method: 'GET', url: '/api/v1/risk-assessments', headers });
    assert.equal(register.response.statusCode, 200);
    assert.equal(register.body.data[0].clientId, client.body.id);
    assert.equal(register.body.data[0].clientName, 'Risk Client');

    const clientProfile = await request(app, {
      method: 'GET', url: `/api/v1/clients/${client.body.id}/risk-profile`, headers,
    });
    assert.equal(clientProfile.response.statusCode, 200);
    assert.equal(clientProfile.body.source, 'client');
    assert.equal(clientProfile.body.riskVerdict, 'Growth');
    assert.equal(clientProfile.body.workflowStatus, 'submitted');

    const reviewed = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-profile/reviewed`, headers });
    assert.equal(reviewed.response.statusCode, 200);
    assert.equal(reviewed.body.workflowStatus, 'reviewed');
    const confirmed = await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${created.body.accessToken}/confirm` });
    assert.equal(confirmed.response.statusCode, 200);
    assert.ok(confirmed.body.clientConfirmedAt);
    const applied = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-profile/applied`, headers });
    assert.equal(applied.response.statusCode, 200);
    assert.equal(applied.body.workflowStatus, 'applied');
    const appliedWorkspace = await request(app, { method: 'GET', url: `/api/v1/clients/${client.body.id}/workspace`, headers });
    assert.equal(appliedWorkspace.body.riskProfile.workflowStatus, 'applied');
    assert.deepEqual(appliedWorkspace.body.riskProfile.answers, answers);
    const isolatedClient = await request(app, {
      method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Separate', lastName: 'Household' },
    });
    const isolatedWorkspace = await request(app, { method: 'GET', url: `/api/v1/clients/${isolatedClient.body.id}/workspace`, headers });
    assert.deepEqual(isolatedWorkspace.body.riskProfile, { data: null });
    const history = await request(app, { method: 'GET', url: `/api/v1/clients/${client.body.id}/risk-profile/history`, headers });
    assert.equal(history.response.statusCode, 200);
    assert.ok(history.body.data.length >= 3);

    const advisorAnswers = {
      'time-horizon-main': 1, 'time-horizon-retirement': 1, 'loss-reaction': 1, 'drawdown-tolerance': 1,
      'income-stability': 1, 'net-worth-income': 1, experience: 1, 'understanding-risk': 1,
      'emergency-fund': 1, 'liquidity-needs': 1, 'goal-timing-flexibility': 1, 'past-behavior': 1,
      'regret-reaction': 1, 'portfolio-concentration': 1,
    };
    const advisorSaved = await request(app, {
      method: 'PUT', url: `/api/v1/clients/${client.body.id}/risk-profile`, headers, payload: { answers: advisorAnswers },
    });
    assert.equal(advisorSaved.response.statusCode, 200);
    assert.equal(advisorSaved.body.source, 'advisor');
    assert.equal(advisorSaved.body.riskVerdict, 'Conservative');

    const profiles = await request(app, { method: 'GET', url: '/api/v1/risk-profiles', headers });
    assert.equal(profiles.response.statusCode, 200);
    assert.equal(profiles.body.data[0].clientId, client.body.id);
    assert.equal(profiles.body.data[0].riskVerdict, 'Conservative');

    const exported = await request(app, {
      method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-profile/export`, headers,
    });
    assert.equal(exported.response.statusCode, 200);
    assert.equal(typeof exported.body.exportCode, 'string');

    const receivingClient = await request(app, {
      method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Imported', lastName: 'Household' },
    });
    const imported = await request(app, {
      method: 'POST', url: `/api/v1/clients/${receivingClient.body.id}/risk-profile/import`, headers,
      payload: { exportCode: exported.body.exportCode },
    });
    assert.equal(imported.response.statusCode, 200);
    assert.equal(imported.body.source, 'imported');
    assert.equal(imported.body.riskVerdict, 'Conservative');
    assert.deepEqual(imported.body.answers, advisorAnswers);
  } finally {
    await app.close();
  }
});

test('risk-profile workflow requires explicit review and never lets stale edits overwrite a submission', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, {
      method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: 'adviser@soundthesis.local' },
    });
    const headers = {
      authorization: `Bearer ${login.body.token}`,
      'x-organization-id': login.body.memberships[0].organizationId,
    };
    const client = await request(app, {
      method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Flow', lastName: 'Client' },
    });
    const base = `/api/v1/clients/${client.body.id}/risk-profile`;
    const complete = (value: number) => ({
      'time-horizon-main': value, 'time-horizon-retirement': value, 'loss-reaction': value, 'drawdown-tolerance': value,
      'income-stability': value, 'net-worth-income': value, experience: value, 'understanding-risk': value,
      'emergency-fund': value, 'liquidity-needs': value, 'goal-timing-flexibility': value, 'past-behavior': value,
      'regret-reaction': value, 'portfolio-concentration': value,
    });

    // An incomplete profile cannot be reviewed, and nothing is applied unreviewed.
    const partial = await request(app, { method: 'PUT', url: base, headers, payload: { answers: { 'time-horizon-main': 8 }, expectedVersion: 0 } });
    assert.equal(partial.body.workflowStatus, 'draft');
    assert.equal((await request(app, { method: 'POST', url: `${base}/reviewed`, headers })).response.statusCode, 409);
    assert.equal((await request(app, { method: 'POST', url: `${base}/applied`, headers })).response.statusCode, 409);

    // A complete adviser save stays a draft until it is explicitly reviewed.
    const adviserComplete = await request(app, { method: 'PUT', url: base, headers, payload: { answers: complete(3), expectedVersion: partial.body.version } });
    assert.equal(adviserComplete.body.status, 'completed');
    assert.equal(adviserComplete.body.workflowStatus, 'draft');
    assert.equal(adviserComplete.body.reviewedAt, null);

    // A stale editor is rejected.
    const stale = await request(app, { method: 'PUT', url: base, headers, payload: { answers: complete(1), expectedVersion: partial.body.version } });
    assert.equal(stale.response.statusCode, 409);
    assert.equal(stale.body.error.code, 'RISK_PROFILE_CHANGED');

    // Link out → client submits. A draft save after submission cannot move the status back.
    const link = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    const token = link.body.accessToken;
    const linked = await request(app, { method: 'GET', url: base, headers });
    assert.equal(linked.body.workflowStatus, 'sent');
    await request(app, { method: 'PATCH', url: `/api/v1/public/risk-assessments/${token}/draft`, payload: { answers: { 'time-horizon-main': 8 } } });
    assert.equal((await request(app, { method: 'GET', url: base, headers })).body.workflowStatus, 'client_in_progress');
    const submitted = await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${token}/submit`, payload: { answers: complete(10) } });
    assert.equal(submitted.response.statusCode, 200);
    const afterSubmit = await request(app, { method: 'GET', url: base, headers });
    assert.equal(afterSubmit.body.workflowStatus, 'submitted');
    assert.ok(afterSubmit.body.submittedAt);

    // An editor that loaded the profile before the submission cannot overwrite it.
    const overwrite = await request(app, { method: 'PUT', url: base, headers, payload: { answers: complete(1), expectedVersion: linked.body.version } });
    assert.equal(overwrite.response.statusCode, 409);
    assert.deepEqual((await request(app, { method: 'GET', url: base, headers })).body.answers, complete(10));

    // Editing the submission during review keeps it submitted and client-sourced.
    const corrected = await request(app, { method: 'PUT', url: base, headers, payload: { answers: { ...complete(10), experience: 5 }, expectedVersion: afterSubmit.body.version } });
    assert.equal(corrected.body.workflowStatus, 'submitted');
    assert.equal(corrected.body.source, 'client');
    assert.equal(corrected.body.submittedAt, afterSubmit.body.submittedAt);

    // Review → apply; a later edit returns the profile to draft for re-review.
    assert.equal((await request(app, { method: 'POST', url: `${base}/reviewed`, headers })).body.workflowStatus, 'reviewed');
    assert.equal((await request(app, { method: 'POST', url: `${base}/reviewed`, headers })).response.statusCode, 409);
    const applied = await request(app, { method: 'POST', url: `${base}/applied`, headers });
    assert.equal(applied.body.workflowStatus, 'applied');
    const edited = await request(app, { method: 'PUT', url: base, headers, payload: { answers: complete(3), expectedVersion: applied.body.version } });
    assert.equal(edited.body.workflowStatus, 'draft');
    assert.equal(edited.body.source, 'advisor');

    // Revoking the only open link hands the profile back to the adviser.
    const second = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    assert.equal((await request(app, { method: 'GET', url: base, headers })).body.workflowStatus, 'sent');
    await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments/${second.body.assessment.id}/revoked`, headers });
    assert.equal((await request(app, { method: 'GET', url: base, headers })).body.workflowStatus, 'draft');
  } finally {
    await app.close();
  }
});

test('client confirmation covers the current reviewed profile only', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: 'adviser@soundthesis.local' } });
    const headers = { authorization: `Bearer ${login.body.token}`, 'x-organization-id': login.body.memberships[0].organizationId };
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Confirm', lastName: 'Client' } });
    const base = `/api/v1/clients/${client.body.id}/risk-profile`;
    const complete = (value: number) => ({
      'time-horizon-main': value, 'time-horizon-retirement': value, 'loss-reaction': value, 'drawdown-tolerance': value,
      'income-stability': value, 'net-worth-income': value, experience: value, 'understanding-risk': value,
      'emergency-fund': value, 'liquidity-needs': value, 'goal-timing-flexibility': value, 'past-behavior': value,
      'regret-reaction': value, 'portfolio-concentration': value,
    });

    const link = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    const token = link.body.accessToken;
    await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${token}/submit`, payload: { answers: complete(10) } });

    // Not reviewed yet: nothing to confirm and no reviewed answers shared.
    const beforeReview = await request(app, { method: 'GET', url: `/api/v1/public/risk-assessments/${token}` });
    assert.equal(beforeReview.body.reviewedAnswers, null);
    assert.equal((await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${token}/confirm` })).response.statusCode, 409);

    // The adviser corrects one answer, then reviews. The client sees the corrected profile.
    const submitted = await request(app, { method: 'GET', url: base, headers });
    const corrected = { ...complete(10), experience: 3 };
    await request(app, { method: 'PUT', url: base, headers, payload: { answers: corrected, expectedVersion: submitted.body.version } });
    await request(app, { method: 'POST', url: `${base}/reviewed`, headers });
    const reviewed = await request(app, { method: 'GET', url: `/api/v1/public/risk-assessments/${token}` });
    assert.deepEqual(reviewed.body.reviewedAnswers, corrected);
    assert.deepEqual(reviewed.body.answers, complete(10));
    const confirmed = await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${token}/confirm` });
    assert.equal(confirmed.response.statusCode, 200);
    assert.ok(confirmed.body.clientConfirmedAt);

    // Any later change to the answers clears the confirmation.
    const afterConfirm = await request(app, { method: 'GET', url: base, headers });
    const edited = await request(app, { method: 'PUT', url: base, headers, payload: { answers: complete(3), expectedVersion: afterConfirm.body.version } });
    assert.equal(edited.body.clientConfirmedAt, null);

    // A newer questionnaire supersedes the old link: it keeps its own answers
    // but can no longer see or confirm the household profile.
    await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    const oldLink = await request(app, { method: 'GET', url: `/api/v1/public/risk-assessments/${token}` });
    assert.equal(oldLink.response.statusCode, 200);
    assert.equal(oldLink.body.workflowStatus, null);
    assert.equal(oldLink.body.reviewedAnswers, null);
    const staleConfirm = await request(app, { method: 'POST', url: `/api/v1/public/risk-assessments/${token}/confirm` });
    assert.equal(staleConfirm.response.statusCode, 409);
    assert.equal(staleConfirm.body.error.code, 'RISK_ASSESSMENT_SUPERSEDED');
  } finally {
    await app.close();
  }
});

test('client drafts do not inject hardcoded sample households into a practice', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, {
      method: 'POST',
      url: '/api/v1/auth/dev-login',
      payload: { email: 'adviser@soundthesis.local' },
    });
    const headers = {
      authorization: `Bearer ${login.body.token}`,
      'x-organization-id': login.body.memberships[0].organizationId,
    };

    const drafts = await request(app, { method: 'GET', url: '/api/v1/client-drafts', headers });
    assert.equal(drafts.response.statusCode, 200);
    assert.equal(drafts.body.data.length, 0);

    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Real', lastName: 'Household' } });
    assert.equal(client.response.statusCode, 201);
    const clients = await request(app, { method: 'GET', url: '/api/v1/clients', headers });
    assert.equal(clients.response.statusCode, 200);
    assert.ok(clients.body.data.some((row: { name: string }) => row.name === 'Real Household'));
    assert.ok(!clients.body.data.some((row: { name: string }) => row.name === 'Sample Household'));
  } finally {
    await app.close();
  }
});

test('creating a replacement risk link revokes the unfinished previous link', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: 'adviser@soundthesis.local' } });
    const headers = { authorization: `Bearer ${login.body.token}`, 'x-organization-id': login.body.memberships[0].organizationId };
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Link', lastName: 'Owner' } });
    const first = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    const second = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/risk-assessments`, headers, payload: {} });
    assert.equal(first.response.statusCode, 201);
    assert.equal(second.response.statusCode, 201);
    const oldLink = await request(app, { method: 'GET', url: `/api/v1/public/risk-assessments/${first.body.accessToken}` });
    assert.equal(oldLink.response.statusCode, 410);
    const currentLink = await request(app, { method: 'GET', url: `/api/v1/public/risk-assessments/${second.body.accessToken}` });
    assert.equal(currentLink.response.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('an unassigned adviser cannot discover another adviser’s client', async () => {
  const store = createInMemoryStore();
  const owner = await store.findUserByEmail('adviser@soundthesis.local');
  assert.ok(owner);
  const organization = (await store.listMemberships(owner.id))[0];
  assert.ok(organization);
  const adviser = await store.upsertUser({ authUserId: 'second-adviser', email: 'second.adviser@example.com', fullName: 'Second Adviser' });
  await store.addMembership({ user: adviser, organization: { id: organization.organizationId, name: organization.organizationName }, role: 'wealth_practitioner' });
  const app = await buildApp(store);
  try {
    const ownerLogin = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: owner.email } });
    const ownerHeaders = { authorization: `Bearer ${ownerLogin.body.token}`, 'x-organization-id': organization.organizationId };
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers: ownerHeaders, payload: { firstName: 'Private', lastName: 'Household' } });
    assert.equal(client.response.statusCode, 201);

    const adviserLogin = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: adviser.email } });
    const adviserHeaders = { authorization: `Bearer ${adviserLogin.body.token}`, 'x-organization-id': organization.organizationId };
    const list = await request(app, { method: 'GET', url: '/api/v1/clients', headers: adviserHeaders });
    assert.equal(list.response.statusCode, 200);
    assert.equal(list.body.data.length, 0);
    const forbidden = await request(app, { method: 'GET', url: `/api/v1/clients/${client.body.id}`, headers: adviserHeaders });
    assert.equal(forbidden.response.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('field encryption uses authenticated AES-256 encryption', () => {
  const cipher = new FieldCipher('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
  const encrypted = cipher.encryptJson({ pan: 'ABCDE1234F', balance: 1_500_000 });
  assert.notEqual(encrypted.ciphertext, 'ABCDE1234F');
  assert.deepEqual(cipher.decryptJson(encrypted), { pan: 'ABCDE1234F', balance: 1_500_000 });
});

test('database-backed API refuses to start without its field-encryption key', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalKey = process.env.FIELD_ENCRYPTION_KEY;
  try {
    process.env.DATABASE_URL = 'postgresql://postgres:password@localhost:5432/soundthesis';
    delete process.env.FIELD_ENCRYPTION_KEY;
    assert.throws(() => createStore(), /FIELD_ENCRYPTION_KEY is required/);
  } finally {
    if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDatabaseUrl;
    if (originalKey === undefined) delete process.env.FIELD_ENCRYPTION_KEY;
    else process.env.FIELD_ENCRYPTION_KEY = originalKey;
  }
});

test('calculate accepts the row shapes the web app stores and returns real projections', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const login = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email: 'adviser@soundthesis.local' } });
    const headers = { authorization: `Bearer ${login.body.token}`, 'x-organization-id': login.body.memberships[0].organizationId };
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Shape', lastName: 'Check' } });
    const clientId = client.body.id as string;

    // Exactly the payloads CalculatorContext sends for a new asset, liability and goal.
    const asset = await request(app, {
      method: 'POST', url: `/api/v1/clients/${clientId}/assets`, headers,
      payload: { name: 'Equity MF', assetType: 'equity', assetCategory: 'equity', currency: 'INR', currentValue: 5_000_000, expectedReturn: 12, liquidateAtRetirement: true },
    });
    assert.equal(asset.response.statusCode, 201);
    await request(app, {
      method: 'POST', url: `/api/v1/clients/${clientId}/liabilities`, headers,
      payload: { name: 'Home loan', liabilityType: 'loan', outstandingAmount: 2_000_000, interestRate: 8.5, monthlyPayment: 25_000, metadata: { tenureYears: 10, includeInExpenses: true } },
    });
    await request(app, {
      method: 'POST', url: `/api/v1/clients/${clientId}/goals`, headers,
      payload: { name: 'Education', targetAmount: 1_000_000, yearsToGoal: 10, priority: 'important', inflationRate: 8, recurring: false },
    });

    const plan = await request(app, { method: 'POST', url: `/api/v1/clients/${clientId}/plans`, headers, payload: { name: 'Plan' } });
    const planId = plan.body.id as string;
    await request(app, {
      method: 'POST', url: `/api/v1/plans/${planId}/versions`, headers,
      payload: {
        inputSnapshot: {
          currentAge: 35, retirementAge: 60, lifeExpectancy: 85, inflation: 6,
          sip: { amount: 50_000, stepUp: 0, equitySplit: 100, debtSplit: 0, equityReturn: 12, debtReturn: 7 },
          swp: { monthlyNeedToday: 100_000, postRetirementReturn: 8, taxRate: 0, startAge: 60, endAge: 85 },
        },
        assumptionsSnapshot: {},
      },
    });

    const calculation = await request(app, { method: 'POST', url: `/api/v1/plans/${planId}/calculate`, headers, payload: {} });
    assert.equal(calculation.response.statusCode, 200);
    const result = calculation.body.result;
    assert.equal(result.investableAssets, 5_000_000);
    assert.equal(result.totalLiabilities, 2_000_000);
    assert.equal(result.netWorth, 3_000_000);
    // ₹50L at 12% plus a ₹50k/month SIP for 25 years is well above ₹10Cr.
    assert.ok(result.projectedCorpus > 100_000_000, `projectedCorpus was ${result.projectedCorpus}`);
    assert.ok(result.requiredCorpus > 0);
    assert.ok(result.probabilityOfSuccess > 0);
  } finally {
    await app.close();
  }
});

test('calculate reads rates as percentage points, so 1% inflation is not 100%', async () => {
  const { calculatePlan } = await import('../src/calculations.js');
  const profile = { assets: [], liabilities: [], goals: [], cashflows: [] } as unknown as Parameters<typeof calculatePlan>[2];
  const base = { currentAge: 35, retirementAge: 60, lifeExpectancy: 85, sip: { amount: 50_000 }, swp: { monthlyNeedToday: 100_000, postRetirementReturn: 8 } };
  const one = calculatePlan({ ...base, inflation: 1 }, {}, profile, 'seed');
  const six = calculatePlan({ ...base, inflation: 6 }, {}, profile, 'seed');
  assert.ok(one.requiredCorpus < six.requiredCorpus, 'higher inflation needs a larger corpus');
  assert.ok(one.requiredCorpus < 1e10, `requiredCorpus at 1% inflation was ${one.requiredCorpus}`);
});

async function signIn(app: Awaited<ReturnType<typeof buildApp>>, email = 'adviser@soundthesis.local') {
  const login = await request(app, { method: 'POST', url: '/api/v1/auth/dev-login', payload: { email } });
  assert.equal(login.response.statusCode, 200);
  return { authorization: `Bearer ${login.body.token}`, 'x-organization-id': login.body.memberships[0].organizationId as string };
}

async function addMember(store: ReturnType<typeof createInMemoryStore>, authUserId: string, role: 'wealth_practitioner' | 'read_only') {
  const owner = await store.findUserByEmail('adviser@soundthesis.local');
  const organization = (await store.listMemberships(owner!.id))[0];
  const user = await store.upsertUser({ authUserId, email: `${authUserId}@example.com`, fullName: authUserId });
  await store.addMembership({ user, organization: { id: organization.organizationId, name: organization.organizationName }, role });
  return user;
}

test('financial resource bodies are validated and cannot set row-owned fields', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const headers = await signIn(app);
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Valid', lastName: 'Body' } });
    const base = `/api/v1/clients/${client.body.id}`;

    // The payloads the web app sends are accepted, extra metadata included.
    const asset = await request(app, { method: 'POST', url: `${base}/assets`, headers, payload: { name: 'Equity MF', assetType: 'equity', assetCategory: 'equity', currency: 'INR', currentValue: 100, expectedReturn: 12, liquidateAtRetirement: true, note: 'kept' } });
    assert.equal(asset.response.statusCode, 201);
    assert.equal(asset.body.note, 'kept');
    assert.equal((await request(app, { method: 'POST', url: `${base}/liabilities`, headers, payload: { name: 'Loan', liabilityType: 'loan', outstandingAmount: 10, interestRate: 8.5, monthlyPayment: 1, metadata: { tenureYears: 10, includeInExpenses: true } } })).response.statusCode, 201);
    const cashflow = await request(app, { method: 'POST', url: `${base}/cashflows`, headers, payload: { type: 'income', name: 'Household income', annualAmount: 1200, monthlyAmount: 100, metadata: { source: 'planning-studio' } } });
    assert.equal(cashflow.response.statusCode, 201);
    assert.equal((await request(app, { method: 'PATCH', url: `${base}/cashflows/${cashflow.body.id}`, headers, payload: { monthlyAmount: 200 } })).response.statusCode, 200);
    const goal = await request(app, { method: 'POST', url: `${base}/goals`, headers, payload: { name: 'Education', targetAmount: 1000, yearsToGoal: 10, priority: 'important', inflationRate: 8, recurring: false } });
    assert.equal(goal.response.statusCode, 201);

    // Reproduced defects are rejected.
    const invalid: [string, string, unknown][] = [
      ['PATCH', `${base}/assets/${asset.body.id}`, { id: 'hijack' }],
      ['PATCH', `${base}/assets/${asset.body.id}`, { status: 'active' }],
      ['POST', `${base}/assets`, { name: 'x', clientId: client.body.id }],
      ['POST', `${base}/assets`, { name: 'x', currentValue: -1e9 }],
      ['POST', `${base}/assets`, [{ name: 'x' }]],
      ['POST', `${base}/goals`, { name: 'x', targetAmount: 'abc' }],
      ['PATCH', `${base}/goals/${goal.body.id}`, { yearsToGoal: -5 }],
      ['PATCH', `${base}/goals/${goal.body.id}`, { inflationRate: 101 }],
      ['POST', `${base}/cashflows`, { type: 'bonus', monthlyAmount: 1 }],
    ];
    for (const [method, url, payload] of invalid) {
      const result = await request(app, { method: method as 'POST' | 'PATCH', url, headers, payload });
      assert.equal(result.response.statusCode, 400, `${method} ${url} ${JSON.stringify(payload)}`);
      assert.equal(result.body.error.code, 'VALIDATION_ERROR');
    }

    // The record keeps its id and an archived record stays archived.
    const archived = await request(app, { method: 'POST', url: `${base}/assets/${asset.body.id}/archive`, headers });
    assert.equal(archived.body.status, 'archived');
    const profile = await request(app, { method: 'GET', url: `${base}/profile`, headers });
    assert.deepEqual(profile.body.assets.map((item: { id: string; status: string }) => [item.id, item.status]), [[asset.body.id, 'archived']]);
  } finally {
    await app.close();
  }
});

test('stored data never overrides a resource row id or status', async () => {
  const store = createInMemoryStore();
  const owner = await store.findUserByEmail('adviser@soundthesis.local');
  const organizationId = (await store.listMemberships(owner!.id))[0].organizationId;
  const client = await store.createClient(organizationId, owner!, { firstName: 'Row', lastName: 'Owned' });
  const record = await store.createResource(organizationId, client.id, 'assets', { name: 'x', id: 'hijack', status: 'active' });
  assert.notEqual(record!.id, 'hijack');
  await store.archiveResource(organizationId, client.id, 'assets', String(record!.id));
  await store.updateResource(organizationId, client.id, 'assets', String(record!.id), { status: 'active', id: 'hijack' });
  const profile = await store.getProfile(organizationId, client.id);
  assert.equal(profile!.assets[0].id, record!.id);
  assert.equal(profile!.assets[0].status, 'archived');
});

test('read-only members cannot edit clients or run calculations, and names cannot be blanked', async () => {
  const store = createInMemoryStore();
  await addMember(store, 'read-only-member', 'read_only');
  const app = await buildApp(store);
  try {
    const owner = await signIn(app);
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers: owner, payload: { firstName: 'Role', lastName: 'Check' } });
    const plan = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/plans`, headers: owner, payload: { name: 'Plan' } });
    await request(app, { method: 'POST', url: `/api/v1/plans/${plan.body.id}/versions`, headers: owner, payload: { inputSnapshot: { currentAge: 35, retirementAge: 60, lifeExpectancy: 85 } } });

    const blank = await request(app, { method: 'PATCH', url: `/api/v1/clients/${client.body.id}`, headers: owner, payload: { firstName: '' } });
    assert.equal(blank.response.statusCode, 400);

    const readOnly = await signIn(app, 'read-only-member@example.com');
    const edit = await request(app, { method: 'PATCH', url: `/api/v1/clients/${client.body.id}`, headers: readOnly, payload: { notes: 'changed' } });
    assert.equal(edit.response.statusCode, 403);
    const calculate = await request(app, { method: 'POST', url: `/api/v1/plans/${plan.body.id}/calculate`, headers: readOnly, payload: {} });
    assert.equal(calculate.response.statusCode, 403);
    const audit = await request(app, { method: 'GET', url: '/api/v1/audit-events', headers: owner });
    assert.ok(!audit.body.data.some((event: { eventType: string }) => event.eventType === 'calculation.completed'));
  } finally {
    await app.close();
  }
});

test('audit events and client drafts are limited to households an adviser is assigned to', async () => {
  const store = createInMemoryStore();
  await addMember(store, 'unassigned-adviser', 'wealth_practitioner');
  let privateClientId = '';
  const listClientDrafts = store.listClientDrafts.bind(store);
  store.listClientDrafts = async (organizationId: string) => {
    const now = new Date().toISOString();
    return [...await listClientDrafts(organizationId), { id: '11111111-1111-4111-8111-111111111111', clientId: privateClientId, name: 'Private Household draft', status: 'active', isSample: false, sampleKey: null, data: {}, createdAt: now, updatedAt: now }];
  };
  const app = await buildApp(store);
  try {
    const owner = await signIn(app);
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers: owner, payload: { firstName: 'Private', lastName: 'Household' } });
    privateClientId = client.body.id;
    const plan = await request(app, { method: 'POST', url: `/api/v1/clients/${privateClientId}/plans`, headers: owner, payload: { name: 'Plan' } });
    await request(app, { method: 'POST', url: `/api/v1/plans/${plan.body.id}/versions`, headers: owner, payload: {} });
    await request(app, { method: 'POST', url: '/api/v1/client-drafts', headers: owner, payload: { name: 'Unlinked intake' } });

    const ownerAudit = await request(app, { method: 'GET', url: '/api/v1/audit-events', headers: owner });
    assert.ok(ownerAudit.body.data.some((event: { eventType: string }) => event.eventType === 'plan.version_created'));
    assert.equal((await request(app, { method: 'GET', url: '/api/v1/client-drafts', headers: owner })).body.data.length, 2);

    const adviser = await signIn(app, 'unassigned-adviser@example.com');
    const audit = await request(app, { method: 'GET', url: '/api/v1/audit-events', headers: adviser });
    assert.equal(audit.response.statusCode, 200);
    assert.equal(audit.body.data.length, 0);
    assert.ok(!JSON.stringify(audit.body).includes(privateClientId));
    const drafts = await request(app, { method: 'GET', url: '/api/v1/client-drafts', headers: adviser });
    assert.deepEqual(drafts.body.data.map((draft: { name: string }) => draft.name), ['Unlinked intake']);
  } finally {
    await app.close();
  }
});

test('a practice the caller does not belong to is refused rather than swapped', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const headers = await signIn(app);
    const result = await request(app, { method: 'GET', url: '/api/v1/clients', headers: { ...headers, 'x-organization-id': 'some-other-practice' } });
    assert.equal(result.response.statusCode, 403);
    assert.equal(result.body.error.code, 'ORGANIZATION_FORBIDDEN');
  } finally {
    await app.close();
  }
});

test('unknown or malformed ids return 404 and client errors keep their 4xx status', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const headers = await signIn(app);
    const missing = '22222222-2222-4222-8222-222222222222';
    const patchReport = await request(app, { method: 'PATCH', url: `/api/v1/reports/${missing}`, headers, payload: { status: 'approved' } });
    assert.equal(patchReport.response.statusCode, 404);
    assert.equal(patchReport.body.error.code, 'REPORT_NOT_FOUND');
    const archiveReport = await request(app, { method: 'POST', url: `/api/v1/reports/${missing}/archive`, headers });
    assert.equal(archiveReport.response.statusCode, 404);
    assert.equal(archiveReport.body.error.code, 'REPORT_NOT_FOUND');

    for (const [url, code] of [
      ['/api/v1/clients/not-a-uuid', 'CLIENT_NOT_FOUND'],
      ['/api/v1/plans/not-a-uuid', 'PLAN_NOT_FOUND'],
      ['/api/v1/reports?clientId=not-a-uuid', 'CLIENT_NOT_FOUND'],
    ]) {
      const result = await request(app, { method: 'GET', url, headers });
      assert.equal(result.response.statusCode, 404, url);
      assert.equal(result.body.error.code, code);
    }
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Id', lastName: 'Check' } });
    const resource = await request(app, { method: 'PATCH', url: `/api/v1/clients/${client.body.id}/assets/not-a-uuid`, headers, payload: { name: 'x' } });
    assert.equal(resource.response.statusCode, 404);
    assert.equal(resource.body.error.code, 'RESOURCE_NOT_FOUND');

    const malformed = await app.inject({ method: 'POST', url: '/api/v1/clients', headers: { ...headers, 'content-type': 'application/json' }, payload: '{"firstName":' });
    assert.equal(malformed.statusCode, 400);
    const empty = await app.inject({ method: 'POST', url: '/api/v1/clients', headers: { ...headers, 'content-type': 'application/json' }, payload: '' });
    assert.equal(empty.statusCode, 400);
    const tooLarge = await app.inject({ method: 'POST', url: '/api/v1/clients', headers: { ...headers, 'content-type': 'application/json' }, payload: JSON.stringify({ notes: 'x'.repeat(1_100_000) }) });
    assert.equal(tooLarge.statusCode, 413);
  } finally {
    await app.close();
  }
});

test('concurrent plan saves receive distinct version numbers', async () => {
  const app = await buildApp(createInMemoryStore());
  try {
    const headers = await signIn(app);
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers, payload: { firstName: 'Race', lastName: 'Check' } });
    const plan = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/plans`, headers, payload: { name: 'Plan' } });
    const saves = await Promise.all([1, 2, 3].map(() => request(app, { method: 'POST', url: `/api/v1/plans/${plan.body.id}/versions`, headers, payload: {} })));
    assert.deepEqual(saves.map((save) => save.body.versionNumber).sort(), [1, 2, 3]);
  } finally {
    await app.close();
  }
});

test('the workspace endpoint opens a household in one request and respects access', async () => {
  const store = createInMemoryStore();
  await addMember(store, 'workspace-adviser', 'wealth_practitioner');
  const app = await buildApp(store);
  try {
    const owner = await signIn(app);
    const client = await request(app, { method: 'POST', url: '/api/v1/clients', headers: owner, payload: { firstName: 'Open', lastName: 'Fast' } });
    await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/assets`, headers: owner, payload: { name: 'Equity', currentValue: 1_000_000, category: 'equity' } });
    const plan = await request(app, { method: 'POST', url: `/api/v1/clients/${client.body.id}/plans`, headers: owner, payload: { name: 'Plan' } });
    await request(app, { method: 'POST', url: `/api/v1/plans/${plan.body.id}/versions`, headers: owner, payload: { inputSnapshot: { currentAge: 40, retirementAge: 60 } } });

    const workspace = await request(app, { method: 'GET', url: `/api/v1/clients/${client.body.id}/workspace`, headers: owner });
    assert.equal(workspace.response.statusCode, 200);
    assert.equal(workspace.body.client.id, client.body.id);
    assert.equal(workspace.body.profile.assets.length, 1);
    assert.equal(workspace.body.profile.netWorth, 1_000_000);
    assert.equal(workspace.body.plan.id, plan.body.id);
    assert.equal(workspace.body.plan.currentVersion.inputSnapshot.retirementAge, 60);
    assert.deepEqual(workspace.body.riskProfile, { data: null });

    const newHousehold = await request(app, { method: 'POST', url: '/api/v1/clients', headers: owner, payload: { firstName: 'Single', lastName: 'Load' } });
    const plansBeforeOpen = await request(app, { method: 'GET', url: `/api/v1/clients/${newHousehold.body.id}/plans`, headers: owner });
    assert.equal(plansBeforeOpen.body.data.length, 1);
    assert.equal(plansBeforeOpen.body.data[0].name, "Single's Master Plan");
    const firstOpen = await request(app, { method: 'GET', url: `/api/v1/clients/${newHousehold.body.id}/workspace`, headers: owner });
    assert.equal(firstOpen.response.statusCode, 200);
    assert.equal(firstOpen.body.plan.name, 'Single\'s Master Plan');
    assert.match(firstOpen.response.headers['server-timing'] ?? '', /workspace;dur=/);

    const list = await request(app, { method: 'GET', url: '/api/v1/clients', headers: owner });
    assert.equal(list.body.data.find((row: { id: string }) => row.id === client.body.id)?.financialSummary.netWorth, 1_000_000);

    const unassigned = await signIn(app, 'workspace-adviser@example.com');
    const hidden = await request(app, { method: 'GET', url: `/api/v1/clients/${client.body.id}/workspace`, headers: unassigned });
    assert.equal(hidden.response.statusCode, 404);
  } finally {
    await app.close();
  }
});
