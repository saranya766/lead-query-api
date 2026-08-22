-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Leads table
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    user_id UUID NOT NULL,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(50) NOT NULL,
    country_code VARCHAR(10) NOT NULL,
    e164 VARCHAR(50) NOT NULL,
    email VARCHAR(255),
    assigned_to UUID,
    follow_up_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Custom fields table
CREATE TABLE IF NOT EXISTS custom_fields (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    label VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL,
    status BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. Lead custom field values (EAV)
CREATE TABLE IF NOT EXISTS lead_custom_field_values (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    field_id UUID NOT NULL REFERENCES custom_fields(id) ON DELETE CASCADE,
    value TEXT,
    
    CONSTRAINT unique_lead_custom_field
        UNIQUE (lead_id, field_id)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_leads_tenant_id
    ON leads(tenant_id);

CREATE INDEX IF NOT EXISTS idx_leads_assigned_to
    ON leads(assigned_to);

CREATE INDEX IF NOT EXISTS idx_leads_created_at
    ON leads(created_at);

CREATE INDEX IF NOT EXISTS idx_leads_follow_up_date
    ON leads(follow_up_date);

CREATE INDEX IF NOT EXISTS idx_custom_fields_tenant_id
    ON custom_fields(tenant_id);

CREATE INDEX IF NOT EXISTS idx_lead_custom_field_values_lead_id
    ON lead_custom_field_values(lead_id);

CREATE INDEX IF NOT EXISTS idx_lead_custom_field_values_field_id
    ON lead_custom_field_values(field_id);