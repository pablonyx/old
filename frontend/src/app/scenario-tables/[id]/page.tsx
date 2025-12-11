import { ScenarioTableDetail } from '@/features/scenario-tables/components/ScenarioTableDetail';

interface ScenarioTablePageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function ScenarioTablePage({ params }: ScenarioTablePageProps) {
  const { id } = await params;

  return <ScenarioTableDetail scenarioTableId={parseInt(id, 10)} />;
}
