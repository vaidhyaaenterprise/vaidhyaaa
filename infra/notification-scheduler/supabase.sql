-- Run in the deployment's Supabase SQL Editor after configuring Vault.
begin;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists http with schema extensions;
grant usage on schema cron to postgres;
grant select on cron.job, cron.job_run_details to postgres;

do $check$
begin
  if (
    select count(*)
    from vault.decrypted_secrets
    where name in ('vaidhyaa_notification_api_base_url', 'vaidhyaa_notification_cron_secret')
      and nullif(btrim(decrypted_secret), '') is not null
  ) <> 2 then
    raise exception 'Configure the notification API base URL and cron secret in Supabase Vault.';
  end if;
end;
$check$;

-- Upsert the named job and enable it if it was paused.
select cron.alter_job(
  cron.schedule('vaidhyaa-notifications', '*/15 * * * *', $job$
    do $request$
    declare
      api_base_url text := (
        select rtrim(decrypted_secret, '/') from vault.decrypted_secrets
        where name = 'vaidhyaa_notification_api_base_url'
      );
      cron_secret text := (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'vaidhyaa_notification_cron_secret'
      );
      response extensions.http_response;
      result jsonb;
    begin
      if api_base_url is null or api_base_url !~ '^https://[^/@?#[:space:]]+(/[^@?#[:space:]]*)?$' then
        raise exception 'Set the notification API base URL to the HTTPS deployment URL.';
      end if;
      if nullif(btrim(cron_secret), '') is null or cron_secret ~ '[[:cntrl:]]' then
        raise exception 'Set the notification cron secret to the API deployment CRON_SECRET.';
      end if;

      set local http.curlopt_timeout_ms = '55000';
      select * into response from extensions.http((
        'GET',
        api_base_url || '/internal/jobs/notifications',
        array[extensions.http_header('Authorization', 'Bearer ' || cron_secret)],
        null,
        null
      )::extensions.http_request);

      if response.status <> 200 then
        raise exception 'Notification scheduler returned HTTP %.', response.status;
      end if;

      result := response.content::jsonb;
      result := coalesce(result -> 'data', result);
      if result -> 'disabled' = 'true'::jsonb then
        raise exception 'Notification scheduling is disabled on the API.';
      end if;
      if jsonb_typeof(result -> 'skipped') is distinct from 'boolean' then
        raise exception 'Unexpected notification scheduler response.';
      end if;
    end;
    $request$;
  $job$),
  active => true
);

commit;

select jobid, schedule, active
from cron.job
where jobname = 'vaidhyaa-notifications' and username = current_user;
