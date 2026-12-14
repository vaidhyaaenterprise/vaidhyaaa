import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { describe, expect, it } from 'vitest';
import { buildKnowledgeSearchText } from '@vaidya/shared';

// Never use DATABASE_URL or a remote database. The test isolates its fixtures
// in a temporary schema within an explicitly supplied local test database.
const configuredUrl = process.env.TEST_DATABASE_URL;
const localUrl =
  configuredUrl && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(configuredUrl).hostname)
    ? configuredUrl
    : undefined;
type Row = Record<string, postgres.JSONValue>;
const renames = [
  [
    'first_visit_documents',
    'Should I bring previous reports?',
    'Should I need to bring previous reports for followup?',
  ],
  [
    'first_visit_documents',
    'Should I bring insurance card or policy details?',
    'Should I need to bring insurance card or only a number is enough?',
  ],
  ['facilities', 'Is parking available?', 'Is car parking available?'],
  ['facilities', 'Is lift available?', 'Is lift service available?'],
  ['communication', 'Can I get reports by WhatsApp?', 'Can I get reports by WhatsApp or Email?'],
] as const;
const retired = [
  ['visit_appointments', 'What should I do if I am late for my appointment?'],
  ['visit_appointments', 'Can I get a same-day appointment if slots are available?'],
  ['first_visit_documents', 'Should I bring my current medicines list?'],
  ['first_visit_documents', 'Is ID proof required?'],
  ['communication', 'Can I share photos or documents before visit?'],
] as const;

function fixture(section: string, question: string, overrides: Row = {}): Row {
  return {
    id: randomUUID(),
    clinic_id: '00000000-0000-0000-0000-000000000001',
    section_key: section,
    template_key: `${section}::${question}`,
    question,
    answer: 'The clinic-specific answer stays unchanged.',
    category: 'facility',
    alternative_phrases_json: ['Alternative question', '', '   ', 'Another phrase'],
    status: 'approved',
    qa_approved: true,
    applicable: true,
    removed_at: null,
    source_notes: 'Original notes',
    service_name: 'Original service',
    approved_by_user_id: '00000000-0000-0000-0000-000000000101',
    approved_at: '2026-10-01T00:00:00.000Z',
    embedding: 'old-vector',
    question_embedding: 'old-question-vector',
    answer_embedding: 'old-answer-vector',
    embedding_status: 'generated',
    embedding_model: 'old-model',
    embedding_dimensions: 1024,
    embedding_generated_at: '2026-10-01T00:00:00.000Z',
    embedding_error: 'Old error',
    embedding_source_hash: 'old-hash',
    last_embedding_job_id: randomUUID(),
    search_text: 'Old search text',
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe.skipIf(!localUrl)('028 manual knowledge migration in local PostgreSQL', () => {
  it('renames exact defaults, preserves clinic data, retires only specified defaults, and is repeatable', async () => {
    const client = postgres(localUrl!, { max: 1, prepare: false, connect_timeout: 3 });
    const schema = `knowledge_migration_${randomUUID().replaceAll('-', '')}`;
    const table = `${schema}.clinic_knowledge_base`;
    try {
      // Text stand-ins for vectors suffice because this migration only clears
      // vector values; no extension installation or production tables are used.
      await client.unsafe(`CREATE SCHEMA ${schema}; CREATE TABLE ${table} (
        id uuid PRIMARY KEY, clinic_id uuid NOT NULL, section_key text,
        template_key text, question text NOT NULL, answer text NOT NULL,
        category text, alternative_phrases_json jsonb NOT NULL DEFAULT '[]',
        status text NOT NULL, qa_approved boolean NOT NULL, applicable boolean NOT NULL,
        removed_at timestamptz, source_notes text, service_name text,
        approved_by_user_id uuid, approved_at timestamptz,
        embedding text, question_embedding text, answer_embedding text,
        embedding_status text, embedding_model text, embedding_dimensions integer,
        embedding_generated_at timestamptz, embedding_error text,
        embedding_source_hash text, last_embedding_job_id uuid, search_text text,
        created_at timestamptz, updated_at timestamptz,
        UNIQUE (clinic_id, template_key)
      );`);
      const originals = renames.map(([section, question]) => fixture(section, question));
      const variations = [
        { status: 'needs_update', qa_approved: false },
        { status: 'disabled', applicable: false },
        { removed_at: '2026-10-02T00:00:00.000Z' },
        { answer: ' \n\t ' },
        { qa_approved: false },
      ].map((overrides) =>
        fixture(renames[0][0], renames[0][1], {
          ...overrides,
          clinic_id: randomUUID(),
        }),
      );
      const deletedDefaults = retired.map(([section, question]) => fixture(section, question));
      const untouched = [
        fixture(renames[0][0], renames[0][1], { question: 'My custom wording' }),
        fixture(renames[0][0], renames[0][1], { template_key: null }),
        fixture('custom-section', renames[0][1]),
        fixture(retired[0][0], retired[0][1], { question: 'My custom late-arrival question' }),
        fixture(retired[0][0], retired[0][1], { template_key: null }),
        fixture('other-section', retired[0][1]),
      ].map((row): Row => ({ ...row, clinic_id: randomUUID() }));
      const fixtures = [...originals, ...variations, ...deletedDefaults, ...untouched];
      await client.unsafe(
        `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(
        NULL::${table}, $1::jsonb)`,
        [client.json(fixtures)],
      );
      const getRows = async () =>
        (
          await client.unsafe<{ value: Row }[]>(
            `SELECT row_to_json(knowledge) AS value FROM ${table} knowledge ORDER BY id`,
          )
        ).map((row) => row.value);
      const before = await getRows();
      const migration = readFileSync(
        join(__dirname, '../migrations/028_update_manual_knowledge_questions.sql'),
        'utf8',
      ).replaceAll('public.', `${schema}.`);
      await client.unsafe(migration);
      const after = await getRows();
      expect(after).toHaveLength(fixtures.length);
      const find = (id: unknown) => after.find((row) => row.id === id)!;
      for (const [index, original] of originals.entries()) {
        const changed = find(original.id);
        expect(changed).toMatchObject({
          id: original.id,
          template_key: original.template_key,
          question: renames[index]![2],
          answer: original.answer,
          source_notes: original.source_notes,
          service_name: original.service_name,
          status: original.status,
          qa_approved: true,
          applicable: true,
          removed_at: null,
          approved_by_user_id: original.approved_by_user_id,
          embedding_status: 'stale',
        });
        expect(changed.search_text).toBe(
          buildKnowledgeSearchText({
            question: renames[index]![2],
            answer: original.answer as string,
            category: original.category as string,
            alternativePhrases: original.alternative_phrases_json as string[],
          }),
        );
      }
      for (const original of [...originals, ...variations, ...deletedDefaults]) {
        const changed = find(original.id);
        for (const field of [
          'embedding',
          'question_embedding',
          'answer_embedding',
          'embedding_model',
          'embedding_dimensions',
          'embedding_generated_at',
          'embedding_error',
          'embedding_source_hash',
          'last_embedding_job_id',
        ]) {
          expect(changed[field], `${String(original.id)}: ${field}`).toBeNull();
        }
        expect(changed.answer).toBe(original.answer);
        expect(changed.status).toBe(original.status);
        expect(changed.qa_approved).toBe(original.qa_approved);
        expect(changed.applicable).toBe(original.applicable);
        expect(changed.approved_at).toBe(before.find((row) => row.id === original.id)!.approved_at);
      }
      for (const original of variations) {
        expect(find(original.id).embedding_status).toBe('not_required');
        expect(find(original.id).removed_at).toBe(
          before.find((row) => row.id === original.id)!.removed_at,
        );
      }
      for (const original of deletedDefaults) {
        expect(find(original.id).removed_at).not.toBeNull();
        expect(find(original.id).search_text).toBeNull();
        expect(find(original.id).embedding_status).toBe('not_required');
      }
      for (const original of untouched) {
        expect(find(original.id)).toEqual(before.find((row) => row.id === original.id));
      }
      const retrievable = await client.unsafe<{ id: string }[]>(`SELECT id FROM ${table}
        WHERE removed_at IS NULL AND status = 'approved' AND applicable AND qa_approved`);
      for (const original of deletedDefaults) {
        expect(retrievable.map((row) => row.id)).not.toContain(original.id);
      }
      await client.unsafe(migration);
      expect(await getRows()).toEqual(after);
    } finally {
      try {
        await client.unsafe('ROLLBACK;');
        await client.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE;`);
      } finally {
        await client.end({ timeout: 2 });
      }
    }
  });
});
