import { Toaster as SonnerToaster, type ToastClassnames } from 'sonner';

interface CustomToasterProps {
  /**
   * The position of the toast
   * @default 'top-right'
   */
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center';
}

export function CustomToaster({ position = 'top-right' }: CustomToasterProps) {
  // Define custom classNames for different toast types
  const customClassNames: ToastClassnames = {
    toast: "group border border-border bg-card text-card-foreground shadow-md",
    success: "group border-green-500/20 bg-green-50 text-green-800 dark:border-green-500/30 dark:bg-green-900/20 dark:text-green-400",
    error: "group border-destructive/20 bg-destructive/10 text-destructive dark:border-destructive/30 dark:bg-destructive/20 dark:text-destructive-foreground",
    warning: "group border-yellow-500/20 bg-yellow-50 text-yellow-800 dark:border-yellow-500/30 dark:bg-yellow-900/20 dark:text-yellow-400",
    info: "group border-primary/20 bg-primary/10 text-primary dark:border-primary/30 dark:bg-primary/20 dark:text-primary-foreground",
    title: "font-medium text-foreground",
    description: "text-sm text-foreground/90",
    actionButton: "bg-primary text-primary-foreground hover:bg-primary/90",
    cancelButton: "text-muted-foreground hover:text-foreground",
    closeButton: "text-foreground/50 hover:text-foreground",
  };

  return (
    <SonnerToaster
      position={position}
      toastOptions={{
        classNames: customClassNames,
        duration: 4000, // 4 seconds
      }}
      className="toaster-container"
      closeButton
    />
  );
}
