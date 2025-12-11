'use client';

import { DashboardLayout } from "@/shared/ui/dashboard-layout";
import { Card, CardHeader } from "@/shared/ui/card";
import { NotificationChannels } from "@/components/notifications/NotificationChannels";
import { Title } from "@/shared/ui/Title";

export default function NotificationsPage() {
    return (
        <DashboardLayout
            breadcrumbs={[
                { label: 'Notifications' }
            ]}
        >
            <Card className="border-none shadow-none">
                <CardHeader className="px-0 border-none">
                    <Title removeMargin title="Notifications" />
                </CardHeader>
                <NotificationChannels />

            </Card>
        </DashboardLayout>
    );
}
