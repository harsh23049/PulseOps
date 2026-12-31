-- Only in the disposable rehearsal clone. No generated report or provider usage.
DO $$
BEGIN
 IF current_database() NOT LIKE 'dr_fixture_%' THEN RAISE EXCEPTION 'Expected disposable clone'; END IF;
 INSERT INTO "IncidentInvestigation" (id,"workspaceId","projectId","environmentId","incidentId",status,provider,model,failure)
 SELECT gen_random_uuid(),p.workspace_id,p.id,e.id,i.id,'FAILED','offline','recovery-fixture','DISABLED'
 FROM incidents i JOIN alert_rules r ON r.id=i."ruleId"
 JOIN project_environments e ON e.id=r.environment_id JOIN projects p ON p.id=e.project_id
 WHERE i.status='RESOLVED' AND p.name='Demo service' LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing release fixture'; END IF;
END $$;
