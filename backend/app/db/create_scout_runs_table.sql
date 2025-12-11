-- Create enum type if it doesn't exist
DO $$ BEGIN
    CREATE TYPE scoutrunstatus AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Create scout_runs table
CREATE TABLE IF NOT EXISTS scout_runs (
    id UUID NOT NULL PRIMARY KEY,
    organization_id INTEGER NOT NULL,
    entry_url TEXT NOT NULL,
    status scoutrunstatus NOT NULL,
    pages_discovered INTEGER NOT NULL DEFAULT 0,
    events_captured INTEGER NOT NULL DEFAULT 0,
    max_pages INTEGER NOT NULL DEFAULT 200,
    log_url TEXT,
    error_message TEXT,
    started_at TIMESTAMP WITH TIME ZONE,
    ended_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    FOREIGN KEY(organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

-- Create indexes
CREATE INDEX IF NOT EXISTS ix_scout_runs_organization_id ON scout_runs(organization_id);
CREATE INDEX IF NOT EXISTS ix_scout_runs_status ON scout_runs(status);
