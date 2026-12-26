import { describe, expect, it } from 'vitest';

import {
  assertSupabaseTransactionPoolerUrl,
  EnvValidationError,
  parseApiEnv,
  parseWebEnv,
} from './env';

const validApiEnv: Record<string, string> = {
  NODE_ENV: 'test',
  APP_ENV: 'local',
  API_PORT: '3000',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/vaidya_local',
  JWT_SECRET: 'dev_only_change_me',
  API_BASE_URL: 'http://localhost:3000',
};

describe('parseApiEnv', () => {
  it('accepts separate current and previous integration tokens without exposing a web variable', () => {
    const input = {
      ...validApiEnv,
      INTEGRATION_API_TOKEN: 'integration-current-test-token-0123456789',
      INTEGRATION_API_TOKEN_PREVIOUS: 'integration-previous-test-token-0123456789',
    };
    expect(parseApiEnv(input).INTEGRATION_API_TOKEN).toBe(input.INTEGRATION_API_TOKEN);
    expect(parseApiEnv(input).INTEGRATION_API_TOKEN_PREVIOUS).toBe(
      input.INTEGRATION_API_TOKEN_PREVIOUS,
    );
    expect(parseApiEnv(validApiEnv).INTEGRATION_API_TOKEN).toBeUndefined();
  });

  it.each(['too-short', 'a'.repeat(257), `${'a'.repeat(40)}\ninjected`, `${'a'.repeat(40)} space`])(
    'rejects an invalid integration token',
    (token) => {
      expect(() => parseApiEnv({ ...validApiEnv, INTEGRATION_API_TOKEN: token })).toThrow(
        EnvValidationError,
      );
    },
  );

  it('requires a current integration token when rotation is configured', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        INTEGRATION_API_TOKEN_PREVIOUS: 'previous-integration-test-token-0123456789',
      }),
    ).toThrow('INTEGRATION_API_TOKEN is required');
  });

  it('keeps optional lowercase Sarvam authoring credentials separate from the model API key', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      SARVAM_API_KEY: 'model-test-key',
      sarvam_api_key: 'authoring-test-key',
      sarvam_org_id: 'org-test',
      sarvam_workspace_id: 'workspace-test',
      sarvam_app_id: 'app-test',
      sarvam_app_version: '3',
      sarvam_connection_id: 'connection-test',
    });
    expect(env).toMatchObject({
      SARVAM_API_KEY: 'model-test-key',
      sarvam_api_key: 'authoring-test-key',
      sarvam_org_id: 'org-test',
      sarvam_workspace_id: 'workspace-test',
      sarvam_app_id: 'app-test',
      sarvam_app_version: '3',
      sarvam_connection_id: 'connection-test',
    });
  });

  it('defers incomplete or invalid Sarvam deployment setup validation to deployment operations', () => {
    expect(parseApiEnv(validApiEnv).sarvam_api_key).toBeUndefined();
    const env = parseApiEnv({ ...validApiEnv, sarvam_org_id: '', sarvam_app_version: 'not-ready' });
    expect(env.sarvam_app_version).toBe('not-ready');
    expect(env.sarvam_connection_id).toBeUndefined();
    expect(
      parseApiEnv({ ...validApiEnv, SARVAM_API_KEY: 'model-only' }).sarvam_api_key,
    ).toBeUndefined();
    expect(
      parseApiEnv({ ...validApiEnv, sarvam_api_key: 'authoring-only' }).SARVAM_API_KEY,
    ).toBeUndefined();
  });

  it('preserves a malformed explicit Sarvam connection for request-time rejection instead of a silent shared default', () => {
    expect(parseApiEnv({ ...validApiEnv, sarvam_connection_id: '\n' }).sarvam_connection_id).toBe(
      '\n',
    );
    expect(
      parseApiEnv({ ...validApiEnv, sarvam_connection_id: '   ' }).sarvam_connection_id,
    ).toBeUndefined();
  });

  it('defaults Evolution off and the WhatsApp country code to 91', () => {
    const env = parseApiEnv(validApiEnv);
    expect(env.EVOLUTION_ENABLED).toBe(false);
    expect(env.WHATSAPP_DEFAULT_COUNTRY_CODE).toBe('91');
    expect(env.EVOLUTION_TIMEOUT_MS).toBe(10000);
  });

  it('parses the configured Evolution provider without altering its key', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      EVOLUTION_ENABLED: 'true',
      EVOLUTION_API_URL: 'https://evolution.example.test',
      EVOLUTION_API_KEY: 'test-evolution-key',
      EVOLUTION_INSTANCE: 'clinic instance',
      WHATSAPP_DEFAULT_COUNTRY_CODE: '91',
      EVOLUTION_TIMEOUT_MS: '8000',
    });
    expect(env).toMatchObject({
      EVOLUTION_ENABLED: true,
      EVOLUTION_API_KEY: 'test-evolution-key',
      EVOLUTION_INSTANCE: 'clinic instance',
      EVOLUTION_TIMEOUT_MS: 8000,
    });
  });

  it('validates Evolution connection fields only when explicitly enabled', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        EVOLUTION_ENABLED: 'false',
        EVOLUTION_API_URL: 'not-ready',
        WHATSAPP_DEFAULT_COUNTRY_CODE: 'not-ready',
      }),
    ).not.toThrow();
    expect(() => parseApiEnv({ ...validApiEnv, EVOLUTION_ENABLED: 'true' })).toThrow(
      'EVOLUTION_API_URL is required',
    );
  });

  it('accepts a complete optional phone verification fallback', () => {
    const primary = {
      EVOLUTION_ENABLED: 'true',
      EVOLUTION_API_URL: 'https://evolution.example.test',
      EVOLUTION_API_KEY: 'test-key',
      EVOLUTION_INSTANCE: 'clinic',
    };
    const fallback = {
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_URL: 'https://fallback.example.test',
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_KEY: 'test-fallback-key',
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_INSTANCE: 'backup',
    };
    expect(parseApiEnv({ ...validApiEnv, ...primary, ...fallback })).toMatchObject(fallback);
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        ...primary,
        EVOLUTION_PHONE_VERIFICATION_FALLBACK_INSTANCE: 'backup',
      }),
    ).toThrow('EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_URL is required');
  });

  it.each([
    { EVOLUTION_API_URL: 'ftp://evolution.example.test' },
    { EVOLUTION_API_URL: 'https://user:private-value@evolution.example.test' },
    { EVOLUTION_API_URL: 'https://evolution.example.test?apikey=private-value' },
    { EVOLUTION_API_URL: 'https://evolution.example.test#fragment' },
    { EVOLUTION_API_KEY: '' },
    { EVOLUTION_API_KEY: 'test-key\ninjected' },
    { EVOLUTION_INSTANCE: '' },
    { EVOLUTION_INSTANCE: '..' },
    { EVOLUTION_INSTANCE: 'instance\ninjected' },
    { WHATSAPP_DEFAULT_COUNTRY_CODE: '+91' },
    { WHATSAPP_DEFAULT_COUNTRY_CODE: '0' },
  ])('rejects unsafe or incomplete enabled Evolution configuration: %j', (patch) => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        EVOLUTION_ENABLED: 'true',
        EVOLUTION_API_URL: 'https://evolution.example.test',
        EVOLUTION_API_KEY: 'test-key',
        EVOLUTION_INSTANCE: 'clinic',
        ...patch,
      }),
    ).toThrow(EnvValidationError);
  });

  it.each(['0', '30001', 'not-a-timeout'])('bounds the Evolution timeout: %s', (timeout) => {
    expect(() => parseApiEnv({ ...validApiEnv, EVOLUTION_TIMEOUT_MS: timeout })).toThrow(
      EnvValidationError,
    );
  });
  it('parses valid API environment', () => {
    const env = parseApiEnv(validApiEnv);
    expect(env.API_PORT).toBe(3000);
    expect(env.DATABASE_URL).toContain('postgresql://');
    expect(env.QUEUE_MODE).toBe('inline');
    expect(env.JOB_WORKER_ENABLED).toBe(false);
    expect(env.EMBEDDING_DIMENSIONS).toBe(1024);
  });

  it('accepts the canonical Brevo API key without changing the secret', () => {
    const key = ' test-brevo-api-key ';
    const env = parseApiEnv({ ...validApiEnv, BREVO_API_KEY: key });
    expect(env.BREVO_API_KEY).toBe(key);
  });

  it('maps the exact existing Vercel Brevo_apikey name to the canonical key', () => {
    const input = { ...validApiEnv, Brevo_apikey: 'test-brevo-alias-key' };
    const env = parseApiEnv(input);
    expect(env.BREVO_API_KEY).toBe('test-brevo-alias-key');
    expect(env).not.toHaveProperty('Brevo_apikey');
    expect(input).not.toHaveProperty('BREVO_API_KEY');
  });

  it('prefers a configured canonical Brevo key when both names are present', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      BREVO_API_KEY: 'test-canonical-key',
      Brevo_apikey: 'test-alias-key',
    });
    expect(env.BREVO_API_KEY).toBe('test-canonical-key');
  });

  it.each(['', '   '])('uses the Brevo alias when the canonical key is blank (%j)', (blank) => {
    const env = parseApiEnv({
      ...validApiEnv,
      BREVO_API_KEY: blank,
      Brevo_apikey: 'test-alias-key',
    });
    expect(env.BREVO_API_KEY).toBe('test-alias-key');
  });

  it('treats blank Brevo keys as an unconfigured provider', () => {
    const env = parseApiEnv({ ...validApiEnv, BREVO_API_KEY: ' ', Brevo_apikey: '' });
    expect(env.BREVO_API_KEY).toBeUndefined();
  });

  it('requires a Gemini API key when Gemini embeddings are enabled', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        EMBEDDING_PROVIDER: 'gemini',
        EMBEDDING_MODEL: 'gemini-embedding-001',
      }),
    ).toThrow('GEMINI_API_KEY is required');
  });

  it('accepts a configured Gemini embedding provider', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      EMBEDDING_PROVIDER: 'gemini',
      EMBEDDING_MODEL: 'gemini-embedding-001',
      EMBEDDING_DIMENSIONS: '1024',
      GEMINI_API_KEY: 'test-gemini-api-key',
    });

    expect(env.EMBEDDING_PROVIDER).toBe('gemini');
    expect(env.EMBEDDING_DIMENSIONS).toBe(1024);
  });

  it('rejects an embedding dimension that cannot fit the database schema', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        EMBEDDING_DIMENSIONS: '768',
      }),
    ).toThrow('EMBEDDING_DIMENSIONS must be 1024');
  });

  it('accepts a secure Supabase URL for QA', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      APP_ENV: 'qa',
      JWT_SECRET: 'qa-test-secret-with-at-least-32-characters',
      DATABASE_URL:
        'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:5432/postgres?sslmode=require',
    });
    expect(env.DATABASE_URL).toContain('supabase.com');
  });

  it('requires Supabase for local application development', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/vaidya_local',
      }),
    ).toThrow('Supabase PostgreSQL connection URL');
  });

  it('rejects a local database URL outside local and test environments', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        APP_ENV: 'qa',
        JWT_SECRET: 'qa-test-secret-with-at-least-32-characters',
      }),
    ).toThrow('must use a Supabase PostgreSQL connection URL');
  });

  it('rejects an insecure Supabase database URL outside local and test environments', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        APP_ENV: 'qa',
        JWT_SECRET: 'qa-test-secret-with-at-least-32-characters',
        DATABASE_URL:
          'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:5432/postgres',
      }),
    ).toThrow('must set sslmode=require');
  });

  it('fails when required env is missing', () => {
    const { DATABASE_URL: _removed, ...incomplete } = validApiEnv;
    expect(() => parseApiEnv(incomplete)).toThrow(EnvValidationError);
    try {
      parseApiEnv(incomplete);
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const envError = error as EnvValidationError;
      expect(envError.issues.some((issue) => issue.path.includes('DATABASE_URL'))).toBe(true);
    }
  });

  it('maps legacy redis queue mode to bullmq', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      QUEUE_MODE: 'redis',
      REDIS_URL: 'redis://localhost:6379',
    });
    expect(env.QUEUE_MODE).toBe('bullmq');
  });

  it('requires REDIS_URL when QUEUE_MODE is bullmq', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        QUEUE_MODE: 'bullmq',
      }),
    ).toThrow(EnvValidationError);
  });

  it('parses JOB_WORKER_ENABLED=true', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      JOB_WORKER_ENABLED: 'true',
    });
    expect(env.JOB_WORKER_ENABLED).toBe(true);
  });

  it('defaults receptionist agent tool loop to sarvam-105b and fastpath to sarvam-30b', () => {
    const env = parseApiEnv(validApiEnv);
    expect(env.RECEPTIONIST_AGENT_MODEL).toBe('sarvam-105b');
    expect(env.RECEPTIONIST_AGENT_FASTPATH_MODEL).toBe('sarvam-30b');
    expect(env.RECEPTIONIST_AGENT_FALLBACK_MODEL).toBe('sarvam-105b');
  });

  it('uses a platform-provided HTTP port when present', () => {
    const env = parseApiEnv({ ...validApiEnv, PORT: '8080' });

    expect(env.PORT).toBe(8080);
  });

  it('treats blank hosting variables as unset so defaults still apply', () => {
    const env = parseApiEnv({
      ...validApiEnv,
      APP_ENV: '   ',
      API_PORT: '',
      API_BASE_URL: '',
      PRIMARY_LLM_PROVIDER: '',
      SMTP_PORT: '',
    });

    expect(env.APP_ENV).toBe('local');
    expect(env.API_PORT).toBe(3000);
    expect(env.API_BASE_URL).toBe('http://localhost:3000');
    expect(env.PRIMARY_LLM_PROVIDER).toBe('mock');
    expect(env.SMTP_PORT).toBe(465);
  });

  it('still rejects a blank required secret', () => {
    expect(() => parseApiEnv({ ...validApiEnv, JWT_SECRET: '   ' })).toThrow(EnvValidationError);
  });

  it('rejects a development JWT secret in a hosted environment', () => {
    expect(() =>
      parseApiEnv({
        ...validApiEnv,
        APP_ENV: 'production',
        DATABASE_URL:
          'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:6543/postgres?sslmode=require',
        JWT_SECRET: 'dev_only_change_me_use_a_long_secret',
      }),
    ).toThrow('JWT_SECRET must be a random secret');
  });
});

describe('parseWebEnv', () => {
  it('parses valid web environment', () => {
    const env = parseWebEnv({
      NODE_ENV: 'development',
      WEB_PORT: '3001',
      API_BASE_URL: 'http://localhost:3000',
    });
    expect(env.WEB_PORT).toBe(3001);
    expect(env.API_BASE_URL).toBe('http://localhost:3000');
  });

  it('uses web defaults for blank hosting variables', () => {
    const env = parseWebEnv({
      NODE_ENV: 'development',
      WEB_PORT: '',
      API_BASE_URL: ' ',
    });

    expect(env.WEB_PORT).toBe(3001);
    expect(env.API_BASE_URL).toBe('http://localhost:3000');
  });
});

describe('assertSupabaseTransactionPoolerUrl', () => {
  it('accepts a secure Supabase transaction pooler URL', () => {
    expect(() =>
      assertSupabaseTransactionPoolerUrl(
        'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:6543/postgres?sslmode=require',
      ),
    ).not.toThrow();
  });

  it('rejects the Supabase session pooler used by the previous Vercel configuration', () => {
    expect(() =>
      assertSupabaseTransactionPoolerUrl(
        'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:5432/postgres?sslmode=require',
      ),
    ).toThrow('transaction pooler URL on port 6543');
  });
});
