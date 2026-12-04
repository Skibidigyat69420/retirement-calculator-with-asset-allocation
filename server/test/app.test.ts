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
