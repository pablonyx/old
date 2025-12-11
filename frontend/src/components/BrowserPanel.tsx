'use client';

import React, { useRef } from 'react';

export default function BrowserPanel({
  canvasRef,
  isLoading = false,
  wsConnected = false
}: {
  canvasRef?: React.RefObject<HTMLCanvasElement>,
  isLoading?: boolean,
  wsConnected?: boolean
}) {
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const actualCanvasRef = canvasRef || localCanvasRef;

  return (
    <div className="w-full h-full">
      <div className="flex absolute left-0 right-0 top-0 bottom-0">
        <div className="relative overflow-auto">
          <div className="w-full h-full overflow-hidden">
            <div className="relative h-full overflow-hidden py-2">
              <div className="absolute top-[1.00rem] left-1/2 flex flex-col justify-center max-w-full max-h-[calc(100%_-_32px)] rounded-md overflow-visible bg-black">
                {/* Browser Chrome */}
                <div className="flex flex-col w-full px-1 bg-neutral-300 rounded-tl-md rounded-tr-md">
                  <div className="flex h-10 items-center justify-start px-2">
                    <div className="flex gap-[0.38rem]">
                      <div className="w-2 h-2 bg-red-400 rounded-full"></div>
                      <div className="w-2 h-2 bg-amber-400 rounded-full"></div>
                      <div className="w-2 h-2 bg-green-500 rounded-full"></div>
                    </div>
                  </div>
                </div>

                {/* Browser Content */}
                <div
                  className="flex-grow max-w-full overflow-hidden border-2 border-gray-200 border-solid rounded-bl-md rounded-br-md"
                  style={{ outlineOffset: '2px', outlineStyle: 'solid', outlineWidth: '2px' }}
                >
                  {wsConnected ? (
                    <canvas
                      ref={actualCanvasRef}
                      width={1280}
                      height={720}
                      className="w-full border-0"
                      tabIndex={0}
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center w-full h-full bg-gray-600">
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        height="80"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="white"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-20 h-20"
                      >
                        <path d="M4 8h16" fill="none" stroke="#ffffff"></path>
                        <path d="M4 4m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z" fill="none" stroke="#ffffff"></path>
                        <path d="M8 4v4" fill="none" stroke="#ffffff"></path>
                      </svg>
                      <span className="text-xl font-bold text-white">Browser</span>
                      <span className="text-gray-100 text-center m-1">Press preview or record to start the browser</span>
                      {isLoading && <span className="text-gray-100 mt-2">Loading...</span>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
