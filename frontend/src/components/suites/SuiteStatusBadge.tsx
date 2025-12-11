import { StatusBadge } from "@shared/ui/status-badge";

interface SuiteStatusBadgeProps {
    status?: string | null;
}

export const SuiteStatusBadge = ({ status }: SuiteStatusBadgeProps) => {
    if (!status) {
        return <StatusBadge status="not_run" label="Not Run" />;
    }
    switch (status) {
        case 'completed':
            return <StatusBadge status="success" />;
        case 'failed':
        case 'aborted':
            return <StatusBadge status="failed" />;
        case 'system_exception':
            return <StatusBadge status="system_error" />;
        case 'running':
            return <StatusBadge status="not_run" label="Running" />;
        default:
            return <StatusBadge status="not_run" label={status || ""} />;
    }
};
