import { AlertCircle } from 'lucide-react';
import { Button } from '@shared/ui/button';

interface ErrorLoadProps {
  error: string | null;
  resetAction?: () => void;
  buttonText?: string;
}

export default function ErrorLoad({
  error,
  resetAction,
  buttonText = 'Reset and try again',
}: ErrorLoadProps) {
  return (
    <div className="flex flex-col items-center p-8 text-center text-red-500">
      <AlertCircle className="mb-2 h-8 w-8" />
      <p>Error loading: {error}</p>
      {resetAction && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={resetAction}>
          {buttonText}
        </Button>
      )}
    </div>
  );
}
