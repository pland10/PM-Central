DO $$
DECLARE a text; b text;
BEGIN
  SELECT string_agg(to_char(received_at, 'HH24:MI:SS') || ' ' || left(email_id, 8) || ' ' ||
         regexp_replace(coalesce(outcome, '<null>'), '[^ ,@]+@[^ ,]+', '<addr>', 'g'), ' | ' ORDER BY received_at)
    INTO a FROM note_reply_inbox WHERE received_at > now() - interval '10 hours';
  SELECT string_agg(id::text || ' ' || to_char(created_at, 'HH24:MI:SS') || ' len=' || length(body) || ' html=' || (body_html IS NOT NULL)::text, ' | ' ORDER BY created_at)
    INTO b FROM work_order_notes WHERE wo_number = '100578';
  RAISE EXCEPTION 'DIAG INBOX: % ### NOTES_100578: %', a, b;
END $$;
