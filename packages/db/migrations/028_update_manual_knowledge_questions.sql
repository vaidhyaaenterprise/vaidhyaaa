-- Keep existing template identities, clinic answers, approvals and custom edits.
-- Renamed, approved answers become stale until the clinic regenerates embeddings.
BEGIN;

LOCK TABLE public.clinic_knowledge_base IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE manual_knowledge_question_updates_028 ON COMMIT DROP AS
WITH renames (section_key, old_question, new_question) AS (
  VALUES
    ('first_visit_documents', 'Should I bring previous reports?',
     'Should I need to bring previous reports for followup?'),
    ('first_visit_documents', 'Should I bring insurance card or policy details?',
     'Should I need to bring insurance card or only a number is enough?'),
    ('facilities', 'Is parking available?', 'Is car parking available?'),
    ('facilities', 'Is lift available?', 'Is lift service available?'),
    ('communication', 'Can I get reports by WhatsApp?',
     'Can I get reports by WhatsApp or Email?')
)
SELECT
  knowledge.id,
  renames.new_question,
  knowledge.status = 'approved'
    AND knowledge.qa_approved
    AND knowledge.applicable
    AND knowledge.removed_at IS NULL
    AND knowledge.answer !~ '^[[:space:]]*$' AS needs_embedding,
  btrim(regexp_replace(concat_ws(' ',
    CASE WHEN knowledge.category IS NOT NULL
      AND knowledge.category !~ '^[[:space:]]*$'
      THEN 'Category: ' || btrim(knowledge.category) END,
    'Question: ' || renames.new_question,
    CASE WHEN phrases.value IS NOT NULL
      THEN 'Alternative phrases: ' || phrases.value END,
    'Answer: ' || btrim(knowledge.answer)
  ), '[[:space:]]+', ' ', 'g')) AS search_text
FROM public.clinic_knowledge_base AS knowledge
JOIN renames
  ON knowledge.section_key = renames.section_key
  AND knowledge.template_key = renames.section_key || '::' || renames.old_question
  AND knowledge.question = renames.old_question
LEFT JOIN LATERAL (
  SELECT string_agg(phrase.value, ', ' ORDER BY phrase.ordinal) AS value
  FROM jsonb_array_elements_text(CASE
    WHEN jsonb_typeof(knowledge.alternative_phrases_json) = 'array'
      THEN knowledge.alternative_phrases_json
    ELSE '[]'::jsonb
  END) WITH ORDINALITY AS phrase(value, ordinal)
  WHERE phrase.value !~ '^[[:space:]]*$'
) AS phrases ON true;

UPDATE public.clinic_knowledge_base AS knowledge
SET
  question = changed.new_question,
  search_text = CASE WHEN knowledge.removed_at IS NULL THEN changed.search_text ELSE NULL END,
  embedding = NULL,
  question_embedding = NULL,
  answer_embedding = NULL,
  embedding_status = CASE WHEN changed.needs_embedding THEN 'stale' ELSE 'not_required' END,
  embedding_model = NULL,
  embedding_dimensions = NULL,
  embedding_generated_at = NULL,
  embedding_error = NULL,
  embedding_source_hash = NULL,
  last_embedding_job_id = NULL,
  updated_at = now()
FROM manual_knowledge_question_updates_028 AS changed
WHERE knowledge.id = changed.id;

-- Retire only untouched built-in question text. Keep answers for audit/history,
-- and leave clinic-authored questions and customized versions of defaults alone.
WITH retired (section_key, question) AS (
  VALUES
    ('visit_appointments', 'What should I do if I am late for my appointment?'),
    ('visit_appointments', 'Can I get a same-day appointment if slots are available?'),
    ('first_visit_documents', 'Should I bring my current medicines list?'),
    ('first_visit_documents', 'Is ID proof required?'),
    ('communication', 'Can I share photos or documents before visit?')
)
UPDATE public.clinic_knowledge_base AS knowledge
SET
  removed_at = now(),
  search_text = NULL,
  embedding = NULL,
  question_embedding = NULL,
  answer_embedding = NULL,
  embedding_status = 'not_required',
  embedding_model = NULL,
  embedding_dimensions = NULL,
  embedding_generated_at = NULL,
  embedding_error = NULL,
  embedding_source_hash = NULL,
  last_embedding_job_id = NULL,
  updated_at = now()
FROM retired
WHERE knowledge.section_key = retired.section_key
  AND knowledge.template_key = retired.section_key || '::' || retired.question
  AND knowledge.question = retired.question
  AND knowledge.removed_at IS NULL;

-- New starter questions remain unsaved catalog drafts with no invented answers.
COMMIT;
