import {
  Globe,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  Keyboard,
  Clipboard,
  X,
  MousePointer,
  ChevronDown,
  Square,
  Circle,
  Clock,
  Eye,
  CheckCircle,
  Sparkles,
  Camera,
  Upload,
  ArrowUpDown,
  Hand,
  Move,
  Settings,
  type LucideIcon,
} from 'lucide-react';

export const STEP_ICONS: Record<string, LucideIcon> = {
  // Navigation
  NAVIGATE: Globe,
  GO_BACK: ArrowLeft,
  GO_FORWARD: ArrowRight,
  REFRESH: RotateCcw,

  // Input Actions
  TYPE: Keyboard,
  PASTE: Clipboard,
  CLEAR: X,

  // Click Actions
  CLICK: MousePointer,
  SELECT: ChevronDown,
  CHECKBOX: Square,
  RADIO: Circle,

  // Wait Actions
  WAIT: Clock,
  WAIT_FOR_ELEMENT: Eye,

  // Assertion Steps
  ASSERT: CheckCircle,
  AI_ASSERTION: Sparkles,

  // Media Actions
  SCREENSHOT: Camera,
  UPLOAD: Upload,

  // Advanced Actions
  SCROLL: ArrowUpDown,
  HOVER: Hand,
  DRAG: Move,

  // Custom/Unknown
  CUSTOM: Settings,
  DEFAULT: Circle,
};

export function getStepIcon(stepType: string): LucideIcon {
  return STEP_ICONS[stepType] || STEP_ICONS.DEFAULT;
}
