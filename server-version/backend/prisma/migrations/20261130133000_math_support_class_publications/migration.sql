CREATE TABLE "math_support_class_publications" (
    "school_id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "tool_identity" TEXT NOT NULL CHECK ("tool_identity" ~ '^[a-f0-9]{64}$'),
    "release_hash" TEXT NOT NULL CHECK ("release_hash" ~ '^[a-f0-9]{64}$'),
    "contributors" JSONB NOT NULL CHECK (jsonb_typeof("contributors") = 'object'),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "math_support_class_publications_pkey" PRIMARY KEY ("school_id", "tool_identity", "release_hash"),
    CONSTRAINT "math_support_class_publications_room_fkey" FOREIGN KEY ("school_id", "class_id")
        REFERENCES "organization_units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
