'use client';

import React from 'react';
import { Crown, ShieldCheck, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@shared/ui/select';

export type RoleType = 'owner' | 'admin' | 'member';

interface RoleSelectorProps {
  value: RoleType;
  onChange: (value: RoleType) => void;
  className?: string;
  showOwnerOption?: boolean;
  disabled?: boolean;
}

export const RoleSelector: React.FC<RoleSelectorProps> = ({
  value,
  onChange,
  className,
  showOwnerOption = false,
  disabled = false,
}) => {
  return (
    <Select value={value} onValueChange={val => onChange(val as RoleType)} disabled={disabled}>
      <SelectTrigger className={cn('w-full', className)}>
        <div className="flex items-center gap-2">
          <SelectValue />
        </div>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="member">
          <div className="flex items-center gap-2">
            {getRoleIcon('member', 16, 'text-neutral-900')}
            <span>Member</span>
          </div>
        </SelectItem>
        <SelectItem value="admin">
          <div className="flex items-center gap-2">
            {getRoleIcon('admin', 16, 'text-neutral-900')}
            <span>Admin</span>
          </div>
        </SelectItem>
        {showOwnerOption && (
          <SelectItem value="owner">
            <div className="flex items-center gap-2">
              {getRoleIcon('owner', 16, 'text-neutral-900')}
              <span>Owner</span>
            </div>
          </SelectItem>
        )}
      </SelectContent>
    </Select>
  );
};

export const getRoleIcon = (role: RoleType, size: number = 16, className?: string) => {
  const iconClass =
    className ||
    (role === 'owner' ? 'text-purple-600' : role === 'admin' ? 'text-blue-600' : 'text-green-600');

  switch (role) {
    case 'owner':
      return <Crown size={size} className={iconClass} />;
    case 'admin':
      return <ShieldCheck size={size} className={iconClass} />;
    case 'member':
      return <User size={size} className={iconClass} />;
  }
};

export const getRoleBadgeClasses = (role: RoleType) => {
  return cn(
    'inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold',
    role === 'owner'
      ? 'bg-purple-100 text-purple-800'
      : role === 'admin'
        ? 'bg-blue-100 text-blue-800'
        : 'bg-green-100 text-green-800'
  );
};
