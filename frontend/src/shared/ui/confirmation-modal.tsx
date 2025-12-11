import { ReactNode } from 'react';
import {
  Credenza,
  CredenzaContent,
  CredenzaFooter
} from "@/shared/ui/credenza";
import { Button } from "@/shared/ui/button";

export const ConfirmationModal = ({
  onClose,
  onSubmit,
  entityType,
  entityName,
  additionalDetails,
  actionButtonText,
  actionText,
  includeCancelButton = true,
  variant = "destructive",
  removeConfirmationText = false,
}: {
  entityType: string;
  entityName: string;
  onClose: () => void;
  onSubmit: () => void;
  additionalDetails?: ReactNode;

  actionButtonText?: string;
  actionText?: string;
  includeCancelButton?: boolean;
  variant?: "destructive" | "primary";
  removeConfirmationText?: boolean;
}) => {
  const isDeleteVariant = variant === "destructive";
  const defaultButtonText = isDeleteVariant ? "Delete" : "Confirm";
  const buttonText = actionButtonText || defaultButtonText;

  const getActionText = () => {
    if (actionText) {
      return actionText;
    }
    return isDeleteVariant ? "delete" : "modify";
  };

  return (
    <Credenza open={true} onOpenChange={() => onClose()}>
      <CredenzaContent className="max-w-xl p-6 gap-y-2">
        <div className="flex mb-4">
          <h2 className="my-auto text-xl font-bold">
            {buttonText} {entityType}
          </h2>
        </div>
        {!removeConfirmationText && (
          <p className="mb-2 text-neutral-700">
            Are you sure you want to {getActionText()} <b>{entityName}</b>?
          </p>
        )}
        {additionalDetails && <div className="text-neutral-600 text-sm">{additionalDetails}</div>}
        <CredenzaFooter className="mt-4">
          {includeCancelButton && (
            <Button onClick={onClose} variant="outline">
              Cancel
            </Button>
          )}
          <Button
            onClick={onSubmit}
            variant={variant}
          >
            {buttonText}
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
};
