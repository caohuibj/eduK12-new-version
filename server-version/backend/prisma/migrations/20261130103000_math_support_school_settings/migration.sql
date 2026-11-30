CREATE TABLE "math_support_periods" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    CONSTRAINT "math_support_periods_pkey" PRIMARY KEY ("school_id", "id"),
    CONSTRAINT "math_support_periods_school_id_fkey"
        FOREIGN KEY ("school_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_periods_date_order" CHECK ("starts_on" <= "ends_on")
);

CREATE TABLE "math_support_retention_policies" (
    "id" TEXT NOT NULL,
    "school_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "retention_days" INTEGER NOT NULL,
    "notice" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT "math_support_retention_policies_pkey" PRIMARY KEY ("school_id", "id"),
    CONSTRAINT "math_support_retention_policies_school_id_fkey"
        FOREIGN KEY ("school_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "math_support_retention_policies_positive_values" CHECK ("version" > 0 AND "retention_days" > 0)
);

CREATE INDEX "math_support_retention_policies_school_id_active_idx"
    ON "math_support_retention_policies" ("school_id", "active");
