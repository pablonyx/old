"use client"

import * as React from "react"
import * as SwitchPrimitive from "@radix-ui/react-switch"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const switchVariants = cva(
  "peer inline-flex shrink-0 items-center rounded-full border border-transparent shadow-sm transition-all outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "data-[state=checked]:bg-gray-900 data-[state=unchecked]:bg-gray-200 focus-visible:ring-gray-400 dark:data-[state=checked]:bg-white dark:data-[state=unchecked]:bg-gray-700",
        primary: "data-[state=checked]:bg-indigo-600 data-[state=unchecked]:bg-gray-200 focus-visible:ring-indigo-400 dark:data-[state=unchecked]:bg-gray-700",
        success: "data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-gray-200 focus-visible:ring-blue-400 dark:data-[state=unchecked]:bg-gray-700",
        destructive: "data-[state=checked]:bg-red-600 data-[state=unchecked]:bg-gray-200 focus-visible:ring-red-400 dark:data-[state=unchecked]:bg-gray-700",
      },
      size: {
        sm: "h-4 w-7",
        md: "h-5 w-9",
        lg: "h-6 w-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  }
)

const switchThumbVariants = cva(
  "pointer-events-none block rounded-full bg-white shadow-lg ring-0 transition-transform",
  {
    variants: {
      size: {
        sm: "h-3 w-3 data-[state=checked]:translate-x-3.5 data-[state=unchecked]:translate-x-0.5",
        md: "h-4 w-4 data-[state=checked]:translate-x-4.5 data-[state=unchecked]:translate-x-0.5",
        lg: "h-5 w-5 data-[state=checked]:translate-x-5.5 data-[state=unchecked]:translate-x-0.5",
      },
    },
    defaultVariants: {
      size: "md",
    },
  }
)

export interface SwitchProps
  extends React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>,
    VariantProps<typeof switchVariants> {}

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitive.Root>,
  SwitchProps
>(({ className, variant, size, ...props }, ref) => (
  <SwitchPrimitive.Root
    data-slot="switch"
    className={cn(switchVariants({ variant, size, className }))}
    ref={ref}
    {...props}
  >
    <SwitchPrimitive.Thumb
      data-slot="switch-thumb"
      className={cn(switchThumbVariants({ size }))}
    />
  </SwitchPrimitive.Root>
))
Switch.displayName = SwitchPrimitive.Root.displayName

export { Switch }
