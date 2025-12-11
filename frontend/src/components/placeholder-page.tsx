import { DashboardLayout } from '@/shared/ui/dashboard-layout';

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <DashboardLayout
      breadcrumbs={[
        { label: title }
      ]}
    >
      <div className="space-y-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="text-gray-500">{description}</p>
        </div>

        <div className="flex flex-col items-center justify-center rounded-lg bg-white p-12 text-center shadow">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 text-blue-600">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-8 w-8"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 6v6m0 0v6m0-6h6m-6 0H6"
              />
            </svg>
          </div>
          <h2 className="mb-2 text-xl font-medium">No {title.toLowerCase()} found</h2>
          <p className="mb-6 max-w-md text-gray-500">
            Get started by creating your first {title.toLowerCase()} to help organize and manage
            your web testing workflows.
          </p>
          <button className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-4 py-2 font-medium">
            Create your first {title.toLowerCase().split(' ')[0]}
          </button>
        </div>
      </div>
    </DashboardLayout>
  );
}
