import {
  MousePointer,
  Type,
  Globe,
  CheckCircle,
  Camera,
  Clock,
  Scroll,
  Copy,
  Navigation,
  Timer,
  FileText,
  Eye,
  Package,
  RefreshCw,
  ArrowRight,
  Square,
  Keyboard,
  Download,
  ChevronDown,
  LucideIcon
} from "lucide-react";

const verbIconMap: Record<string, LucideIcon> = {
  // Navigation
  NAVIGATE: Globe,
  GOTO: Navigation,
  GO_BACK: ArrowRight,
  REFRESH: RefreshCw,

  // Interactions
  CLICK: MousePointer,
  TYPE: Type,
  SELECT: ChevronDown,
  HOVER: MousePointer,
  FOCUS: Eye,
  BLUR: Eye,

  // Form actions
  CLEAR: Square,
  PASTE: Keyboard,
  PRESS_KEY: Keyboard,

  // Waiting
  WAIT: Clock,
  WAIT_FOR_ELEMENT: Timer,
  WAIT_FOR_TEXT: Timer,

  // Assertions
  AI_ASSERTION: CheckCircle,
  ASSERT_TEXT_PRESENT: FileText,
  ASSERT_ELEMENT_VISIBLE: Eye,

  // Data
  STORE: Package,
  EXTRACT: Download,
  COPY: Copy,

  // Visual
  SCREENSHOT: Camera,
  SCROLL: Scroll,

  // Exploration tools
  GET_PAGE_INFO: FileText,
  GET_PAGE_TEXT: FileText,
  FIND_ELEMENTS: Eye,
  GET_CLICKABLE_ELEMENTS: MousePointer,

  // Default
  DEFAULT: FileText
};

export function iconForVerb(verb: string): LucideIcon {
  return verbIconMap[verb] || verbIconMap.DEFAULT;
}

export { verbIconMap };
