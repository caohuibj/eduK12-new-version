-- CreateTable
CREATE TABLE "teacher_project_scopes" (
    "project_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "authorized_owner_id" TEXT NOT NULL,
    "can_administer" BOOLEAN NOT NULL DEFAULT false,
    "can_publish" BOOLEAN NOT NULL DEFAULT false,
    "audience_policy_hash" TEXT NOT NULL,
    "wave_plan_ref" TEXT NOT NULL,
    "authority_ref" TEXT NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_project_scopes_pkey" PRIMARY KEY ("project_id")
);

-- CreateTable
CREATE TABLE "teacher_studies" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "owner_id" TEXT NOT NULL,
    "draft" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "study_enabled" BOOLEAN NOT NULL DEFAULT false,
    "allowed_entry" TEXT NOT NULL DEFAULT 'SURVEY',
    "reserved_manifest_id" UUID NOT NULL,
    "approval_record_ref" TEXT,
    "participant_contact_ref" TEXT,
    "capability_snapshot_hash" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_studies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_study_approvals" (
    "id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "record_ref" TEXT NOT NULL,
    "contact_ref" TEXT NOT NULL,
    "manifest_hash" TEXT NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "valid_until" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_study_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_manifests" (
    "id" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "manifest_hash" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "publication_terms" JSONB NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_manifests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teacher_study_commands" (
    "id" UUID NOT NULL,
    "actor_id" TEXT NOT NULL,
    "idempotency_key" UUID NOT NULL,
    "study_id" UUID NOT NULL,
    "request_hash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teacher_study_commands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "teacher_project_scopes_project_id_organization_id_key" ON "teacher_project_scopes"("project_id", "organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_studies_code_key" ON "teacher_studies"("code");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_studies_reserved_manifest_id_key" ON "teacher_studies"("reserved_manifest_id");

-- CreateIndex
CREATE INDEX "teacher_studies_project_id_status_idx" ON "teacher_studies"("project_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_studies_id_reserved_manifest_id_key" ON "teacher_studies"("id", "reserved_manifest_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_study_approvals_study_id_record_ref_key" ON "teacher_study_approvals"("study_id", "record_ref");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_manifests_study_id_key" ON "teacher_manifests"("study_id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_manifests_study_id_id_key" ON "teacher_manifests"("study_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "teacher_study_commands_actor_id_idempotency_key_key" ON "teacher_study_commands"("actor_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "teacher_project_scopes" ADD CONSTRAINT "teacher_project_scopes_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "survey_projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_project_scopes" ADD CONSTRAINT "teacher_project_scopes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_studies" ADD CONSTRAINT "teacher_studies_project_id_organization_id_fkey" FOREIGN KEY ("project_id", "organization_id") REFERENCES "teacher_project_scopes"("project_id", "organization_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_studies" ADD CONSTRAINT "teacher_studies_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_study_approvals" ADD CONSTRAINT "teacher_study_approvals_study_id_fkey" FOREIGN KEY ("study_id") REFERENCES "teacher_studies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teacher_manifests" ADD CONSTRAINT "teacher_manifests_study_id_id_fkey" FOREIGN KEY ("study_id", "id") REFERENCES "teacher_studies"("id", "reserved_manifest_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "teacher_study_commands" ADD CONSTRAINT "teacher_study_commands_study_id_fkey" FOREIGN KEY ("study_id") REFERENCES "teacher_studies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE teacher_project_scopes ADD CONSTRAINT teacher_scope_policy_ck CHECK (
  audience_policy_hash ~ '^[a-f0-9]{64}$' AND btrim(wave_plan_ref) <> '' AND btrim(authority_ref) <> ''
);
ALTER TABLE teacher_studies ADD CONSTRAINT teacher_study_state_ck CHECK (
  allowed_entry = 'SURVEY' AND revision >= 1 AND status IN ('DRAFT','ACTIVE','CLOSED') AND
  (status <> 'DRAFT' OR (NOT study_enabled AND capability_snapshot_hash IS NULL)) AND
  (status <> 'ACTIVE' OR (study_enabled AND capability_snapshot_hash IS NOT NULL AND approval_record_ref IS NOT NULL AND participant_contact_ref IS NOT NULL))
);
ALTER TABLE teacher_study_approvals ADD CONSTRAINT teacher_approval_ck CHECK (
  manifest_hash ~ '^[a-f0-9]{64}$' AND btrim(record_ref) <> '' AND btrim(contact_ref) <> ''
);
ALTER TABLE teacher_manifests ADD CONSTRAINT teacher_manifest_hash_ck CHECK (manifest_hash ~ '^[a-f0-9]{64}$');
CREATE FUNCTION prevent_teacher_manifest_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Published teacher manifests are immutable';
END;
$$;
CREATE TRIGGER teacher_manifest_immutable BEFORE UPDATE OR DELETE ON teacher_manifests
FOR EACH ROW EXECUTE FUNCTION prevent_teacher_manifest_change();
