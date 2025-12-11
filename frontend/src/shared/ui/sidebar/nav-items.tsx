import React from 'react';
import {
  Bell,
  CalendarDays,
  Database,
  File,
  HelpCircle,
  Layers,
  Settings,
  Shield,
  Table2,
  Bug,
} from 'lucide-react';


export interface NavItem {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
  hasDropdown?: boolean;
  highlight?: boolean;
  dropdownItems?: NavItem[];
}

export const NAV_SECTIONS: { id: string; items: NavItem[] }[] = [
  {
    id: 'tests',
    items: [
      { key: 'suites', label: 'Test Suites', href: '/suites', icon: <Layers size={18} /> },
      { key: 'qa', label: 'Autonomous QA', href: '/qa', icon: <Bug size={18} /> },
      { key: 'results', label: 'Results', href: '/results', icon: <Database size={18} /> },
    ],
  },
  {
    id: 'content',
    items: [
      { key: 'scenario-tables', label: 'Scenario Tables', href: '/scenario-tables', icon: <Table2 size={18} /> },
      { key: 'files', label: 'Asset Library', href: '/files', icon: <File size={18} /> },
      { key: 'variables', label: 'Variables', href: '/settings/variables', icon: <Settings size={18} /> },
    ],
  },
  {
    id: 'management',
    items: [
      {
        key: 'notifications',
        label: 'Notifications',
        href: '/notifications',
        icon: <Bell size={18} />,
      },
      { key: 'schedules', label: 'Schedules', href: '/schedules', icon: <CalendarDays size={18} /> },
      { key: 'api-keys', label: 'API Keys', href: '/api-keys', icon: <Shield size={18} /> },
    ],
  },

];

export const HELP_ITEMS: NavItem[] = [
  { key: 'help', label: 'Help', href: 'mailto:founders@withkeystone.com', icon: <HelpCircle size={18} /> },
  // { key: 'docs', label: 'Docs', href: '/docs', icon: <BookOpen size={18} /> },
];
