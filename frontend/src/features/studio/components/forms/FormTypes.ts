import { ActionType } from '../actionTypes';

// FormData can contain any field from any action type
export type FormData = Partial<{
  id: string;
  type: ActionType;
  url: string;
  timeout: number;
  targetType: 'description' | 'coordinates';
  targetDescription: string;
  humanDescription: string;
  x: number;
  y: number;
  useVision: boolean;
  force: boolean;
  value: string;
  delay: number;
  replaceContent: boolean;
  pressEnter: boolean;
  pressKeysSequentially: boolean;
  assertionType: string;
  attributeName: string;
  elementState: string;
  expectedValue: string;
  assertion: string;
  contextType: string;
  caseSensitive: boolean;
  matcherType: 'GLOB' | 'REGEX';
  pattern: string;
  code: string;
  inBrowser: boolean;
}>;

export interface PickedElementData {
  attributes?: Record<string, any>;
  text?: string;
  states?: Record<string, boolean>;
}

export interface ActionItemProps {
  type?: ActionType;
  onSubmit?: (data: any) => void;
  initialData?: FormData;
  onSelectOnPage?: (actionId: string, field: 'targetDescription') => void;
  onAIFind?: (description: string) => Promise<{
    selector: string;
    attributes?: Record<string, any>;
    text?: string;
    states?: Record<string, boolean>;
  } | null>;
  pickedSelector?: string;
  pickedElementData?: {
    selector: string;
    attributes?: Record<string, any>;
    text?: string;
    states?: Record<string, boolean>;
  };
  onRunJs?: (params: { code: string; selector?: string; inBrowser?: boolean }) => Promise<{ success: boolean; result?: any; error?: string }>;
}

// Common props interface for form components, matching their expected prop signature
export interface FormProps {
  formData: FormData;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
  handleSelectChange?: (name: string, value: string) => void;
  handleCheckboxChange?: (name: string, checked: boolean) => void;
  handleRadioChange?: (name: string, value: string) => void;
  handleVariableInsert?: (field: string, variable: string) => void;
  handleSelectOnPage?: () => void;
  handleAIFind?: () => void;
  isAIFindLoading?: boolean;
  elementMetadata?: PickedElementData;
  onRunJs?: ActionItemProps['onRunJs'];
}
