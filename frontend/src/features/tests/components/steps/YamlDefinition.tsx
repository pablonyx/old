import { Card, CardHeader, CardContent } from '@shared/ui/card';
import { Code } from 'lucide-react';

interface YamlDefinitionProps {
  yaml: string | null;
}

export function YamlDefinition({ yaml }: YamlDefinitionProps) {
  return (
    <Card className="border border-gray-200">
      <CardHeader className="border-b border-gray-100 p-4">
        <h2 className="text-lg font-medium">YAML Definition</h2>
      </CardHeader>

      <CardContent className="p-4">
        {yaml ? (
          <pre className="max-h-96 overflow-auto rounded bg-gray-50 p-4 text-xs font-mono">
            {yaml}
          </pre>
        ) : (
          <div className="flex flex-col items-center justify-center p-16 text-center">
            <div className="mb-4 rounded-full bg-gray-100 p-3">
              <Code className="h-6 w-6 text-gray-400" />
            </div>
            <p className="text-gray-600">No YAML definition available</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
