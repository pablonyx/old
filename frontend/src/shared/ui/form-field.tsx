import { ReactNode } from 'react';

interface FormFieldProps {
  label: string;
  children: ReactNode;
  required?: boolean;
  description?: string;
  disabled?: boolean;
}

export function FormField({
  label,
  children,
  required = false,
  description,
  disabled = false,
}: FormFieldProps) {
  return (
    <div
      className={`${disabled ? 'cursor-not-allowed' : ''} w-full grid grid-cols-[25%_70%] grid-rows-[auto] items-start gap-6`}
    >
      <div className="text-sm font-medium">
        <div className="mt-3">
          {label}
          {required && <span className="ml-1 inline-block font-bold text-rose-500">*</span>}
        </div>
      </div>

      <div className={`isolate w-full ${disabled ? 'opacity-50' : ''}`}>
        {children}
        {description && <p className="mt-1 text-xs text-gray-500">{description}</p>}
      </div>
    </div>
  );
}

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  prefixText?: string;
}
export function FormInput({ prefixText, ...props }: FormInputProps) {
  if (prefixText) {
    return (
      <div className={`${props.disabled ? 'cursor-not-allowed' : ''} flex items-center`}>
        <span className="rounded-l-md border border-r-0 border-gray-300 bg-gray-100 px-3 py-2 text-gray-500">
          {prefixText}
        </span>
        <label
          className={`items-center bg-gray-50 ${props.disabled ? 'cursor-not-allowed' : 'cursor-text'} relative flex flex-1 overflow-clip rounded-r-md border border-l-0 border-gray-300 px-4 py-2`}
        >
          <div className="relative flex w-full items-center">
            <input className="w-full bg-transparent outline-none" {...props} />
          </div>
        </label>
      </div>
    );
  }

  return (
    <label
      className={`${props.disabled ? 'cursor-not-allowed' : 'cursor-text'} relative flex items-center overflow-clip rounded-lg border border-gray-200 bg-gray-100 px-4 py-3`}
    >
      <div className="relative flex w-full items-center">
        <input className="w-full bg-transparent outline-none" {...props} />
      </div>
    </label>
  );
}
