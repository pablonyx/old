"use client";

import React from "react";
import { X } from "lucide-react";
import { Button } from "@/shared/ui/button";

interface ChatHeaderProps {
  onClose?: () => void;
  isConnected: boolean;
}

export default function ChatHeader({ onClose, isConnected }: ChatHeaderProps) {
  return (
    <div className="flex items-center justify-between p-4 border-b">
      <div>
        <h3 className="font-semibold">AI Assistant</h3>
        <span className="text-xs text-muted-foreground">
          {isConnected ? "Connected" : "Connecting..."}
        </span>
      </div>

      {onClose && (
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="h-8 w-8"
        >
          <X className="w-4 h-4" />
        </Button>
      )}
    </div>
  );
}
