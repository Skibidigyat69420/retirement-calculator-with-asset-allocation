-- The app no longer ships sample households. Retire whatever earlier
-- migrations installed so no practice sees test data. Rows are archived, not
-- deleted, so an administrator can still recover them if needed.

update sample_draft_catalog
set status = 'archived', updated_at = now()
where status = 'active';

update client_drafts
set status = 'archived', updated_at = now()
where is_sample = true and status = 'active';

update clients
set status = 'archived', updated_at = now()
where status <> 'archived'
  and (
    id in (select client_id from sample_client_workspaces)
    or id in (select client_id from client_drafts where is_sample = true and client_id is not null)
    -- The former development seed's placeholder "Demo Client".
    or id = '00000000-0000-0000-0000-000000000000'
  );
