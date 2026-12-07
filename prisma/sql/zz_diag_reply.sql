DO $$
DECLARE a text;
BEGIN
  SELECT string_agg(id::text || ' wo=' || coalesce(wo_number, '?') || ' woid=' || coalesce(wo_id, '?') || ' len=' || length(body) || ' html=' || coalesce(length(body_html), 0), ' | ' ORDER BY id)
    INTO a FROM work_order_notes WHERE id IN (151, 152, 153);
  RAISE EXCEPTION 'DIAG2 NOTES: %', a;
END $$;
