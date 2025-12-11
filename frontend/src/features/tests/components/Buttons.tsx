import { Button } from '@/shared/ui/button';
import Link from 'next/link';
import { Play, Pencil, Trash2 } from 'lucide-react';

export function RunButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      onClick={onClick}
      variant="outline"
      size="sm"
      className="cursor-pointer flex items-center gap-1 text-indigo-600 border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800"
    >
      <Play size={14} />
      Run
    </Button>
  );
}

export function EditButton({ href, onClick }: { href?: string; onClick?: () => void }) {
  const ButtonContent = () => (
    <Button
      variant="outline"
      size="sm"
      className="cursor-pointer flex items-center gap-1 text-slate-600 border-slate-300 hover:bg-slate-50 hover:text-slate-800"
      onClick={onClick}
    >
      <Pencil size={14} />
      Edit
    </Button>
  );

  if (href) {
    return (
      <Link href={href}>
        <ButtonContent />
      </Link>
    );
  }

  return <ButtonContent />;
}

export function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      onClick={onClick}
      variant="outline"
      size="sm"
      className="cursor-pointer flex items-center gap-1 text-gray-600 border-gray-300 hover:bg-gray-50 hover:text-gray-800"
    >
      <Trash2 size={14} />
      Delete
    </Button>
  );
}
