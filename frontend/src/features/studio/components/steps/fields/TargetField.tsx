'use client';

import { useState, useEffect } from 'react';
import { Label } from '@shared/ui/label';
import { Button } from '@shared/ui/button';
import { MousePointer, MapPin, Target } from 'lucide-react';
import { SelectorField } from './SelectorField';
import { NumberField } from './NumberField';
import { FieldProps } from './BaseField';

interface TargetFieldProps extends FieldProps<any> {
  targetType?: 'description' | 'coordinates';
  targetDescription?: string;
  x?: number;
  y?: number;
  onTargetTypeChange?: (type: 'description' | 'coordinates') => void;
  onCoordinateChange?: (x: number | undefined, y: number | undefined) => void;
  onSelectorChange?: (selector: string) => void;
  onPick?: () => void;
  onPickCoordinate?: () => void;
  onFind?: (text: string) => Promise<void>;
  stepId?: string;
  cache?: any;
  elementDescription?: string;
  isLocatingElement?: boolean;
}

export const TargetField = ({
  label = 'Target',
  onChange,
  targetType = 'description',
  targetDescription = '',
  x,
  y,
  onTargetTypeChange,
  onCoordinateChange,
  onSelectorChange,
  onPick,
  onPickCoordinate,
  onFind,
  required = false,
  disabled = false,
  stepId,
  cache,
  elementDescription,
  isLocatingElement = false,
}: TargetFieldProps) => {
  const [activeMode, setActiveMode] = useState<'description' | 'coordinates'>(targetType);

  useEffect(() => {
    setActiveMode(targetType);
  }, [targetType]);

  const handleModeChange = (mode: 'description' | 'coordinates') => {
    setActiveMode(mode);
    onTargetTypeChange?.(mode);
  };

  const handleCoordinateXChange = (newX: number | undefined) => {
    onCoordinateChange?.(newX, y);
  };

  const handleCoordinateYChange = (newY: number | undefined) => {
    onCoordinateChange?.(x, newY);
  };

  return (
    <div className="space-y-3">
      {/* Header with mode selector */}
      <div className="flex items-center justify-between">
        <Label padded>
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </Label>

        {/* Mode toggle buttons */}
        <div className="flex gap-1 p-1 bg-gray-100 rounded-md">
          <Button
            type="button"
            size="sm"
            variant={activeMode === 'description' ? 'default' : 'ghost'}
            onClick={() => handleModeChange('description')}
            disabled={disabled}
            className="h-7 px-2 text-xs"
          >
            <Target className="h-3 w-3 mr-1" />
            Element
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeMode === 'coordinates' ? 'default' : 'ghost'}
            onClick={() => handleModeChange('coordinates')}
            disabled={disabled}
            className="h-7 px-2 text-xs"
          >
            <MapPin className="h-3 w-3 mr-1" />
            Coordinates
          </Button>
        </div>
      </div>

      {/* Content based on mode */}
      {activeMode === 'description' ? (
        <SelectorField
          label=""
          value={targetDescription}
          onChange={(val) => {
            onSelectorChange?.(val);
            onChange?.(val);
          }}
          onPick={onPick}
          onFind={onFind}
          required={required}
          disabled={disabled}
          stepId={stepId}
          cache={cache}
          elementDescription={elementDescription}
          isLocatingElement={isLocatingElement}
        />
      ) : (
        <div className="space-y-2">
          {/* Coordinate display/input */}
          <div className="flex items-center gap-2 p-3 bg-blue-50 border border-blue-200 rounded-md">
            <MapPin className="h-4 w-4 text-blue-600 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              {(x !== undefined && y !== undefined) ? (
                <div className="text-sm font-medium text-blue-900">
                  Click at position ({x}, {y})
                </div>
              ) : (
                <div className="text-sm text-blue-700">
                  No coordinates selected
                </div>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onPickCoordinate}
              disabled={disabled}
              className="text-blue-700 hover:text-blue-800 hover:bg-blue-100"
            >
              <MousePointer className="h-3.5 w-3.5 mr-1" />
              Pick Point
            </Button>
          </div>

          {/* Manual coordinate input */}
          <div className="grid grid-cols-2 gap-2">
            <NumberField
              label="X"
              value={x ?? 0}
              onChange={handleCoordinateXChange}
              placeholder="0"
              disabled={disabled}
            />
            <NumberField
              label="Y"
              value={y ?? 0}
              onChange={handleCoordinateYChange}
              placeholder="0"
              disabled={disabled}
            />
          </div>

          {/* Coordinate preview info */}
          {(x !== undefined && y !== undefined) && (
            <div className="text-xs text-gray-600 italic">
              Click will occur at pixel position ({x}, {y}) from the top-left corner of the viewport
            </div>
          )}
        </div>
      )}
    </div>
  );
};
