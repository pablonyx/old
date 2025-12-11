'use client';

import { useState, useRef } from 'react';
import { X } from 'lucide-react';
import Image from 'next/image';

interface ImageUploadProps {
  currentImage?: string | null;
  onImageUpload: (imageUrl: string) => void;
  onImageRemove?: () => void;
  shape?: 'square' | 'circle';
  className?: string;
  size?: number;
  placeholderIcon?: React.ReactNode;
  label?: string;
  description?: string;
  acceptedTypes?: string;
}

export function ImageUpload({
  currentImage,
  onImageUpload,
  onImageRemove,
  shape = 'circle',
  className = '',
  size = 100,
  placeholderIcon,
  label = 'Upload Image',
  description = 'JPG, PNG or GIF. Max 20MB.',
  acceptedTypes = 'image/jpeg, image/png, image/gif',
}: ImageUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Reset state
    setError(null);
    setIsUploading(true);

    // Validate file size (1MB limit)
    if (file.size > 1024 * 1024 * 20) {
      setError('File size must be less than 20MB');
      setIsUploading(false);
      return;
    }

    try {
      // For this example, we'll create a data URL for immediate display
      // In a real application, you'd upload to a server/S3 and get a URL back
      const reader = new FileReader();

      reader.onload = event => {
        const result = event.target?.result as string;
        if (result) {
          onImageUpload(result);
        }
        setIsUploading(false);
      };

      reader.onerror = () => {
        setError('Failed to read file');
        setIsUploading(false);
      };

      reader.readAsDataURL(file);
    } catch (err) {
      console.error('Upload error:', err);
      setError('Failed to upload image');
      setIsUploading(false);
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onImageRemove) {
      onImageRemove();
    }
  };

  const containerShape = shape === 'circle' ? 'rounded-full' : 'rounded-lg';

  return (
    <div className={`flex items-center gap-4 ${className}`}>
      <div className="relative" style={{ width: `${size}px`, height: `${size}px` }}>
        <div
          className={`${containerShape} flex items-center justify-center overflow-hidden bg-gray-100 ${!currentImage && 'h-full w-full cursor-pointer border border-gray-200'}`}
          onClick={handleClick}
        >
          {currentImage ? (
            <Image
              src={currentImage}
              alt="Uploaded image"
              width={size}
              height={size}
              className="h-full w-full object-cover"
              unoptimized={currentImage.startsWith('data:')} // Skip optimization for data URLs
            />
          ) : (
            placeholderIcon
          )}

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleChange}
            accept={acceptedTypes}
            className="hidden"
          />
        </div>

        {currentImage && onImageRemove && (
          <button
            type="button"
            onClick={handleRemove}
            className="absolute top-0 right-0 z-10 m-1 rounded-full bg-white p-1 shadow-md hover:bg-gray-50"
          >
            <X size={12} className="text-gray-700" />
          </button>
        )}
      </div>

      <div>
        <h3 className="font-medium">{label}</h3>
        <p className="mt-1 text-sm text-gray-500">{description}</p>
        <button
          type="button"
          onClick={handleClick}
          className="mt-2 text-sm text-blue-600 hover:text-blue-800"
          disabled={isUploading}
        >
          {isUploading ? 'Uploading...' : 'Change image'}
        </button>
        {error && <p className="mt-1 text-sm text-red-500">{error}</p>}
      </div>
    </div>
  );
}
